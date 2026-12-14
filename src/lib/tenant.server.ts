import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { mismoCorreo, normalizarCorreo, patronIlike } from "@/lib/correo-coincidencia";
import { registrarEnvio, resultadoAuth, sitioPublico } from "@/lib/correo.server";
import {
  correoConfirmado,
  esCorreoDeFamilia,
  invitacionesPendientes,
  vincularFichasDocente,
} from "@/lib/vinculacion.server";

function esCorreoExistente(e: { message?: string; code?: string; status?: number }) {
  return e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(e.message ?? "");
}

export const TENANT_ROLES = ["admin", "utp", "editor", "viewer", "docente"] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export async function uidFromToken(accessToken: string): Promise<string> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://sxadthmnijgitmxpdjbu.supabase.co';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_MDd9pxsQKfVCB0j2nUcFtQ_2V7QYOo-';
  const c = createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await c.auth.getClaims(accessToken);
  if (error || !data?.claims?.sub) throw new Error("No autenticado");
  return data.claims.sub as string;
}

export async function requireSuperadmin(uid: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles").select("id")
    .eq("user_id", uid).eq("role", "superadmin").is("colegio_id", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Solo superadmin puede ejecutar esto");
}

export async function requireAdminOf(uid: string, colegioId: string) {
  const { data: sa } = await supabaseAdmin
    .from("user_roles").select("id")
    .eq("user_id", uid).eq("role", "superadmin").is("colegio_id", null).maybeSingle();
  if (sa) return;
  const { data, error } = await supabaseAdmin
    .from("user_roles").select("id")
    .eq("user_id", uid).eq("colegio_id", colegioId).eq("role", "admin").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Solo admin del colegio puede ejecutar esto");
}

export async function getColegioBySlugImpl(slug: string) {
  const { data: c, error } = await supabaseAdmin
    .from("colegios")
    .select("id, nombre, slug, logo_url, color_primario, activo")
    .ilike("slug", patronIlike(slug))
    .maybeSingle();
  if (error) throw error;
  if (!c || !c.activo) return null;
  return c;
}

/**
 * Colegios para el selector público de /login. Solo los activos y de tipo «produccion» (los de
 * «demo» o «prueba» no se listan, aunque siguen accesibles por su enlace /c/<slug>/login), y solo
 * los campos que el selector muestra: nombre, slug y logo. Elegir un colegio no da acceso: la
 * pertenencia se valida al iniciar sesión (validateAndSetActiveColegioImpl).
 */
export async function listColegiosPublicosImpl() {
  const { data, error } = await supabaseAdmin
    .from("colegios")
    .select("nombre, slug, logo_url")
    .eq("activo", true)
    .eq("tipo", "produccion")
    .order("nombre");
  if (error) {
    console.error("listColegiosPublicos failed", error);
    throw new Error("No se pudo cargar la lista de colegios.");
  }
  return (data ?? []).map((c) => ({ nombre: c.nombre, slug: c.slug, logo_url: c.logo_url }));
}

export async function validateAndSetActiveColegioImpl(accessToken: string, slug: string) {
  const uid = await uidFromToken(accessToken);
  const { data: c } = await supabaseAdmin
    .from("colegios").select("id, nombre, slug, logo_url, color_primario")
    .ilike("slug", patronIlike(slug)).eq("activo", true).maybeSingle();
  if (!c) throw new Error("Colegio no encontrado");

  const { data: sa } = await supabaseAdmin
    .from("user_roles").select("id")
    .eq("user_id", uid).eq("role", "superadmin").is("colegio_id", null).maybeSingle();

  // Solo un correo confirmado sirve para vincular la cuenta con invitaciones o fichas.
  const email = await correoConfirmado(uid);

  if (!sa) {
    const { data: m } = await supabaseAdmin
      .from("user_roles").select("role")
      .eq("user_id", uid).eq("colegio_id", c.id);
    if (!m || m.length === 0) {
      if (!email) throw new Error("No perteneces a este colegio");

      let rol: string | null = null;
      let invitacionId: string | null = null;

      // 1. Invitación vigente a este colegio para este correo exacto (cualquier rol).
      const [inv] = await invitacionesPendientes(email, c.id);
      if (inv) {
        rol = inv.role;
        invitacionId = inv.id;
      } else {
        // 2. Ficha docente de este colegio con este correo, sin cuenta o ya de esta cuenta.
        const fichas = await vincularFichasDocente(uid, email, c.id);
        if (fichas.length > 0) rol = "docente";
      }

      if (!rol) {
        // 3. Las familias no ingresan por el acceso de funcionarios.
        if (await esCorreoDeFamilia(email, c.id)) {
          throw new Error(
            "Tu correo está registrado como apoderado. Ingresa por el Portal Apoderados.",
          );
        }
        throw new Error("No perteneces a este colegio");
      }

      const { error: rolErr } = await supabaseAdmin.from("user_roles").upsert(
        { user_id: uid, colegio_id: c.id, role: rol } as never,
        { onConflict: "user_id,colegio_id,role", ignoreDuplicates: true },
      );
      if (rolErr) {
        // Sin rol guardado no se acepta la invitación: queda pendiente para el próximo intento.
        console.error("validateAndSetActiveColegio user_roles failed", rolErr);
        throw new Error("No se pudo registrar tu acceso a este colegio. Intenta nuevamente.");
      }
      if (invitacionId) {
        await supabaseAdmin
          .from("invitaciones")
          .update({ accepted_at: new Date().toISOString() } as never)
          .eq("id", invitacionId);
      }
    }
  }

  // Si tiene ficha docente en este colegio aún sin cuenta, queda vinculada (nunca la de otro).
  if (email) await vincularFichasDocente(uid, email, c.id);

  await supabaseAdmin.from("profiles").update({ colegio_id: c.id }).eq("user_id", uid);
  return c;
}

export async function createColegioImpl(args: {
  accessToken: string; nombre: string; slug: string; adminEmail?: string;
}) {
  const uid = await uidFromToken(args.accessToken);
  await requireSuperadmin(uid);

  const { data: dup } = await supabaseAdmin
    .from("colegios").select("id").ilike("slug", patronIlike(args.slug)).maybeSingle();
  if (dup) throw new Error("Ese slug ya existe");

  const { data: created, error } = await supabaseAdmin
    .from("colegios").insert({
      nombre: args.nombre, slug: args.slug, owner_id: uid, activo: true,
    } as never).select("id, slug, nombre").single();
  if (error) throw error;

  if (args.adminEmail) {
    await supabaseAdmin.from("invitaciones").insert({
      colegio_id: created.id, email: args.adminEmail.toLowerCase(),
      role: "admin", invited_by: uid,
    } as never);
  }
  return created;
}

export async function registerOrganizationImpl(args: {
  nombre: string;
  slug: string;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  phone?: string;
  origen?: string;
}) {
  const email = normalizarCorreo(args.adminEmail);
  const slug = args.slug.trim().toLowerCase();

  const { data: dup } = await supabaseAdmin
    .from("colegios").select("id").ilike("slug", patronIlike(slug)).maybeSingle();
  if (dup) throw new Error("Ese identificador ya está en uso. Elige otro.");

  // La cuenta se crea SIN confirmar: el registro es público y nadie debe poder quedarse con un
  // correo ajeno (una cuenta confirmada recibiría las invitaciones y fichas de ese correo).
  // Auth rechaza el correo repetido, así que no hace falta recorrer la lista de usuarios.
  const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: args.adminPassword,
    email_confirm: false,
    user_metadata: { full_name: args.adminName, phone: args.phone ?? null },
  });
  if (cErr && esCorreoExistente(cErr)) {
    throw new Error("Ese correo ya tiene una cuenta. Inicia sesión en tu colegio.");
  }
  if (cErr || !created?.user) {
    console.error("registerOrganization createUser failed", cErr?.message);
    throw new Error("No se pudo crear la cuenta. Verifica el correo e intenta nuevamente.");
  }
  const userId = created.user.id;

  const { data: colegio, error: colErr } = await supabaseAdmin
    .from("colegios").insert({
      nombre: args.nombre, slug, owner_id: userId, activo: true,
    } as never).select("id, slug, nombre").single();
  if (colErr) {
    console.error("registerOrganization createColegio failed", colErr.message);
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    throw new Error("No se pudo crear la organización. Intenta nuevamente.");
  }

  const { error: rolErr } = await supabaseAdmin.from("user_roles").insert({
    user_id: userId, colegio_id: colegio.id, role: "admin",
  } as never);
  if (rolErr) {
    console.error("registerOrganization user_roles failed", rolErr.message);
    await supabaseAdmin.from("colegios").delete().eq("id", colegio.id);
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    throw new Error("No se pudo crear la organización. Intenta nuevamente.");
  }

  await supabaseAdmin.from("profiles").update({ colegio_id: colegio.id }).eq("user_id", userId);

  const { error: errCorreo } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${sitioPublico(args.origen)}/c/${colegio.slug}/login` },
  });
  const envio = resultadoAuth(errCorreo);
  await registrarEnvio({ colegioId: colegio.id, tipo: "confirmacion_cuenta", destinatario: email, proveedor: "supabase_auth", resultado: envio, referencia: "registro" });
  if (errCorreo) console.warn("registerOrganization resend", errCorreo.code, errCorreo.message);

  return {
    ok: true,
    slug: colegio.slug,
    colegioId: colegio.id,
    estado: errCorreo ? ("correo_no_enviado" as const) : ("activacion_enviada" as const),
    email,
  };
}

export async function listColegiosImpl(accessToken: string) {
  const uid = await uidFromToken(accessToken);
  await requireSuperadmin(uid);
  const { data: rows, error } = await supabaseAdmin
    .from("colegios").select("id, nombre, slug, activo, created_at").order("nombre");
  if (error) throw error;
  return rows;
}

export async function toggleColegioActivoImpl(accessToken: string, id: string, activo: boolean) {
  const uid = await uidFromToken(accessToken);
  await requireSuperadmin(uid);
  const { error } = await supabaseAdmin.from("colegios").update({ activo }).eq("id", id);
  if (error) throw error;
  return { ok: true };
}

export async function getColegioDetailImpl(accessToken: string, id: string) {
  const uid = await uidFromToken(accessToken);
  await requireSuperadmin(uid);

  const { data: c, error } = await supabaseAdmin
    .from("colegios")
    .select("id, nombre, slug, logo_url, color_primario, activo, owner_id, created_at, updated_at")
    .eq("id", id).maybeSingle();
  if (error) throw error;
  if (!c) throw new Error("Colegio no encontrado");

  let ownerEmail: string | null = null;
  let ownerName: string | null = null;
  let ownerPhone: string | null = null;
  let ownerLastSignIn: string | null = null;
  try {
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(c.owner_id);
    ownerEmail = u.user?.email ?? null;
    const meta = (u.user?.user_metadata ?? {}) as Record<string, unknown>;
    ownerName = (meta.full_name as string) ?? (meta.name as string) ?? null;
    ownerPhone = (meta.phone as string) ?? u.user?.phone ?? null;
    ownerLastSignIn = u.user?.last_sign_in_at ?? null;
  } catch (e) {
    console.error("getColegioDetail owner lookup failed", e);
  }

  const [{ count: miembros }, { count: docentes }, { count: cursos }, { count: invitaciones }] = await Promise.all([
    supabaseAdmin.from("user_roles").select("id", { count: "exact", head: true }).eq("colegio_id", c.id),
    supabaseAdmin.from("docentes").select("id", { count: "exact", head: true }).eq("colegio_id", c.id),
    supabaseAdmin.from("cursos").select("id", { count: "exact", head: true }).eq("colegio_id", c.id),
    supabaseAdmin.from("invitaciones").select("id", { count: "exact", head: true }).eq("colegio_id", c.id).is("accepted_at", null),
  ]);

  return {
    colegio: c,
    owner: { email: ownerEmail, name: ownerName, phone: ownerPhone, lastSignInAt: ownerLastSignIn },
    counts: {
      miembros: miembros ?? 0,
      docentes: docentes ?? 0,
      cursos: cursos ?? 0,
      invitacionesPendientes: invitaciones ?? 0,
    },
  };
}

export async function updateColegioImpl(args: {
  accessToken: string; id: string; nombre?: string; slug?: string;
}) {
  const uid = await uidFromToken(args.accessToken);
  await requireSuperadmin(uid);
  const patch: { nombre?: string; slug?: string } = {};
  if (args.nombre !== undefined) patch.nombre = args.nombre.trim();
  if (args.slug !== undefined) {
    const slug = args.slug.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,64}$/.test(slug)) throw new Error("Slug inválido");
    const { data: dup } = await supabaseAdmin
      .from("colegios").select("id").ilike("slug", patronIlike(slug)).neq("id", args.id).maybeSingle();
    if (dup) throw new Error("Ese slug ya está en uso");
    patch.slug = slug;
  }
  if (Object.keys(patch).length === 0) return { ok: true };
  const { error } = await supabaseAdmin.from("colegios").update(patch).eq("id", args.id);
  if (error) throw error;
  return { ok: true };
}

export async function deleteColegioImpl(accessToken: string, id: string, confirmSlug: string) {
  const uid = await uidFromToken(accessToken);
  await requireSuperadmin(uid);
  const { data: c } = await supabaseAdmin
    .from("colegios").select("id, slug").eq("id", id).maybeSingle();
  if (!c) throw new Error("Colegio no encontrado");
  if (c.slug.toLowerCase() !== confirmSlug.trim().toLowerCase()) {
    throw new Error("La confirmación no coincide con el slug");
  }
  const { error } = await supabaseAdmin.from("colegios").delete().eq("id", id);
  if (error) throw error;
  return { ok: true };
}

export async function createInvitacionImpl(args: {
  accessToken: string; colegioId: string; email: string; role: TenantRole;
}) {
  const uid = await uidFromToken(args.accessToken);
  await requireAdminOf(uid, args.colegioId);
  const email = args.email.trim().toLowerCase();
  const { data: row, error } = await supabaseAdmin.from("invitaciones").insert({
    colegio_id: args.colegioId, email, role: args.role, invited_by: uid,
  } as never).select("id, token, email, role, expires_at").single();
  if (error) throw error;
  return row;
}

export async function listInvitacionesImpl(accessToken: string, colegioId: string) {
  const uid = await uidFromToken(accessToken);
  await requireAdminOf(uid, colegioId);
  const { data: rows, error } = await supabaseAdmin.from("invitaciones")
    .select("id, email, role, token, expires_at, accepted_at, created_at")
    .eq("colegio_id", colegioId).order("created_at", { ascending: false });
  if (error) throw error;
  return rows;
}

export async function revokeInvitacionImpl(accessToken: string, id: string) {
  const uid = await uidFromToken(accessToken);
  const { data: inv } = await supabaseAdmin.from("invitaciones")
    .select("colegio_id").eq("id", id).maybeSingle();
  if (!inv) throw new Error("Invitación no existe");
  await requireAdminOf(uid, inv.colegio_id);
  await supabaseAdmin.from("invitaciones").delete().eq("id", id);
  return { ok: true };
}

export async function getInvitacionImpl(token: string) {
  const { data: inv } = await supabaseAdmin.from("invitaciones")
    .select("id, email, role, colegio_id, expires_at, accepted_at")
    .eq("token", token).maybeSingle();
  if (!inv) return null;
  if (inv.accepted_at) return { ...inv, _status: "accepted" as const };
  if (new Date(inv.expires_at) < new Date()) return { ...inv, _status: "expired" as const };
  const { data: c } = await supabaseAdmin.from("colegios")
    .select("nombre, slug, logo_url, color_primario").eq("id", inv.colegio_id).maybeSingle();
  return { ...inv, _status: "valid" as const, colegio: c };
}

export type ResultadoInvitacion =
  | { estado: "aceptada"; slug: string }
  | { estado: "activacion_enviada"; email: string }
  | { estado: "correo_no_enviado"; email: string; motivo: string | null }
  | { estado: "cuenta_existente" };

/**
 * Aceptar una invitación por correo.
 *  - Con sesión: solo si el correo de la cuenta está CONFIRMADO y es exactamente el invitado.
 *  - Sin sesión: se crea la cuenta SIN confirmar y se envía el correo de activación, que vuelve a
 *    este mismo enlace. El rol se otorga recién al aceptar con la sesión iniciada. Así quien solo
 *    tiene el enlace (p. ej. lo vio en Ajustes) no puede crear una cuenta con un correo ajeno.
 */
export async function acceptInvitacionImpl(args: {
  token: string; password?: string; fullName?: string; accessToken?: string; origen?: string;
}): Promise<ResultadoInvitacion> {
  const { data: inv } = await supabaseAdmin.from("invitaciones")
    .select("id, email, role, colegio_id, expires_at, accepted_at, token")
    .eq("token", args.token).maybeSingle();
  if (!inv) throw new Error("Invitación inválida");
  if (inv.accepted_at) throw new Error("Esta invitación ya fue usada");
  if (new Date(inv.expires_at) < new Date()) throw new Error("Invitación expirada");

  if (!args.accessToken) {
    if (!args.password) throw new Error("Falta contraseña");
    const email = normalizarCorreo(inv.email);
    const { error: cErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: args.password,
      email_confirm: false,
      user_metadata: { full_name: args.fullName ?? email.split("@")[0] },
    });
    if (cErr && esCorreoExistente(cErr)) return { estado: "cuenta_existente" };
    if (cErr) {
      console.error("acceptInvitacion createUser failed", cErr.message);
      throw new Error("No se pudo crear la cuenta. Intenta de nuevo o contacta al administrador.");
    }
    const { error: errCorreo } = await supabaseAdmin.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${sitioPublico(args.origen)}/invitacion/${inv.token}` },
    });
    const envio = resultadoAuth(errCorreo);
    await registrarEnvio({ colegioId: inv.colegio_id, tipo: "confirmacion_cuenta", destinatario: email, proveedor: "supabase_auth", resultado: envio, referencia: "invitacion" });
    if (errCorreo) {
      console.warn("acceptInvitacion resend", errCorreo.code, errCorreo.message);
      return { estado: "correo_no_enviado", email, motivo: envio.error };
    }
    return { estado: "activacion_enviada", email };
  }

  const userId = await uidFromToken(args.accessToken);
  const email = await correoConfirmado(userId);
  if (!email) throw new Error("Confirma tu correo (revisa tu bandeja) antes de aceptar la invitación.");
  if (!mismoCorreo(email, inv.email)) throw new Error("Esta invitación es para otro correo");

  // Si el rol no queda guardado no se marca la invitación como aceptada: antes el error se
  // ignoraba (p. ej. un 500 con la base sobrecargada) y la persona quedaba con cuenta pero sin
  // acceso, y sin invitación pendiente que reclamar.
  const { error: rolErr } = await supabaseAdmin.from("user_roles").upsert(
    { user_id: userId, colegio_id: inv.colegio_id, role: inv.role } as never,
    { onConflict: "user_id,colegio_id,role", ignoreDuplicates: true },
  );
  if (rolErr) {
    console.error("acceptInvitacion user_roles failed", rolErr.message);
    throw new Error("No se pudo asignar tu acceso. Intenta nuevamente en unos minutos.");
  }
  if (inv.role === "docente") await vincularFichasDocente(userId, email, inv.colegio_id);
  await supabaseAdmin.from("profiles").update({ colegio_id: inv.colegio_id }).eq("user_id", userId);
  await supabaseAdmin.from("invitaciones").update({ accepted_at: new Date().toISOString() }).eq("id", inv.id);

  const { data: c } = await supabaseAdmin.from("colegios").select("slug").eq("id", inv.colegio_id).single();
  return { estado: "aceptada", slug: c!.slug };
}

/**
 * Al iniciar sesión: aplica las invitaciones pendientes del correo de la cuenta y vincula las
 * fichas docentes sin cuenta que tengan ese correo. Solo con correo confirmado y coincidencia
 * exacta; nunca reasigna una ficha que ya es de otra cuenta.
 */
export async function linkPendingInvitationsImpl(accessToken: string) {
  const uid = await uidFromToken(accessToken);
  const email = await correoConfirmado(uid);
  if (!email) return [];

  const linked: Array<{ colegio_id: string; role: string }> = [];

  for (const inv of await invitacionesPendientes(email)) {
    const { error: rolErr } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: uid, colegio_id: inv.colegio_id, role: inv.role } as never, {
        onConflict: "user_id,colegio_id,role",
        ignoreDuplicates: true,
      });
    if (rolErr) {
      // La invitación queda pendiente para el próximo intento.
      console.error("linkPendingInvitations user_roles failed", rolErr.message);
      continue;
    }
    if (inv.role === "docente") await vincularFichasDocente(uid, email, inv.colegio_id);

    await supabaseAdmin
      .from("profiles")
      .update({ colegio_id: inv.colegio_id } as never)
      .eq("user_id", uid)
      .is("colegio_id", null);

    await supabaseAdmin
      .from("invitaciones")
      .update({ accepted_at: new Date().toISOString() } as never)
      .eq("id", inv.id);

    linked.push({ colegio_id: inv.colegio_id, role: inv.role });
  }

  // Fichas docentes sin cuenta con este correo exacto (creadas por la administración del
  // colegio): se vinculan y se otorga el rol docente en ese colegio.
  for (const f of await vincularFichasDocente(uid, email)) {
    if (!f.nueva) continue;
    const { error: rolErr } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: uid, colegio_id: f.colegio_id, role: "docente" } as never, {
        onConflict: "user_id,colegio_id,role",
        ignoreDuplicates: true,
      });
    if (rolErr) {
      console.error("linkPendingInvitations docente role failed", rolErr.message);
      continue;
    }
    linked.push({ colegio_id: f.colegio_id, role: "docente" });
  }

  return linked;
}

export async function checkSuperadminImpl(accessToken: string) {
  try {
    const uid = await uidFromToken(accessToken);
    const { data: r } = await supabaseAdmin
      .from("user_roles").select("id")
      .eq("user_id", uid).eq("role", "superadmin").is("colegio_id", null).maybeSingle();
    return { isSuperadmin: !!r };
  } catch {
    return { isSuperadmin: false };
  }
}
