// «Invitar docentes»: enlaces con vencimiento y revocables que un administrador comparte por
// WhatsApp o correo. Quien lo abre se registra (con verificación de correo) o inicia sesión y,
// al aceptar, queda con rol «docente» en ese colegio. Tablas: invitaciones_enlace y
// invitaciones_enlace_usos (solo service role; ver la migración 20261211130000).
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdminOf, uidFromToken } from "@/lib/tenant.server";
import { findUserByEmail } from "@/lib/docentes.server";
import {
  estadoEnlace,
  generarTokenEnlace,
  TOKEN_ENLACE_RE,
  vencimientoEnlace,
  type EstadoEnlace,
} from "@/lib/invitacion-docentes.shared";

// Tablas nuevas que aún no están en los tipos generados de Supabase.
const db = supabaseAdmin as unknown as SupabaseClient;

interface FilaEnlace {
  id: string;
  colegio_id: string;
  token: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  usos: number;
  ultimo_uso_at: string | null;
}

const COLUMNAS = "id, colegio_id, token, expires_at, revoked_at, created_at, usos, ultimo_uso_at";

async function enlacePorToken(token: string): Promise<FilaEnlace | null> {
  if (!TOKEN_ENLACE_RE.test(token)) return null;
  const { data, error } = await db.from("invitaciones_enlace").select(COLUMNAS).eq("token", token).maybeSingle();
  if (error) throw new Error("No se pudo leer la invitación.");
  return (data as FilaEnlace | null) ?? null;
}

async function colegioActivo(colegioId: string) {
  const { data } = await supabaseAdmin
    .from("colegios")
    .select("id, nombre, slug, logo_url, activo")
    .eq("id", colegioId)
    .maybeSingle();
  return data && data.activo ? data : null;
}

// ---------------------------------------------------------------------------------------------
// Administración (solo administradores del colegio)
// ---------------------------------------------------------------------------------------------
export async function crearEnlaceDocentesImpl(accessToken: string, colegioId: string, dias: number) {
  const uid = await uidFromToken(accessToken);
  await requireAdminOf(uid, colegioId);
  const { data, error } = await db
    .from("invitaciones_enlace")
    .insert({
      colegio_id: colegioId,
      token: generarTokenEnlace(),
      role: "docente",
      expires_at: vencimientoEnlace(dias),
      created_by: uid,
    })
    .select(COLUMNAS)
    .single();
  if (error) throw new Error("No se pudo crear el enlace.");
  return data as FilaEnlace;
}

export async function listarEnlacesDocentesImpl(accessToken: string, colegioId: string) {
  const uid = await uidFromToken(accessToken);
  await requireAdminOf(uid, colegioId);
  const { data: enlaces, error } = await db
    .from("invitaciones_enlace")
    .select(COLUMNAS)
    .eq("colegio_id", colegioId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("No se pudieron leer los enlaces.");
  const { data: usos } = await db
    .from("invitaciones_enlace_usos")
    .select("enlace_id, user_id, resultado, created_at")
    .eq("colegio_id", colegioId)
    .order("created_at", { ascending: false })
    .limit(500);
  const ids = [...new Set((usos ?? []).map((u) => u.user_id as string))];
  const { data: perfiles } = ids.length
    ? await supabaseAdmin.from("profiles").select("user_id, display_name, email").in("user_id", ids)
    : { data: [] as { user_id: string; display_name: string | null; email: string | null }[] };
  const nombre = new Map((perfiles ?? []).map((p) => [p.user_id, p.display_name || p.email || "Docente"]));
  return ((enlaces ?? []) as FilaEnlace[]).map((e) => ({
    ...e,
    estado: estadoEnlace(e) as EstadoEnlace,
    personas: (usos ?? [])
      .filter((u) => u.enlace_id === e.id)
      .map((u) => ({
        nombre: nombre.get(u.user_id as string) ?? "Docente",
        resultado: u.resultado as "vinculado" | "ya_miembro",
        fecha: u.created_at as string,
      })),
  }));
}

export async function revocarEnlaceDocentesImpl(accessToken: string, id: string) {
  const uid = await uidFromToken(accessToken);
  const { data: e } = await db.from("invitaciones_enlace").select("colegio_id, revoked_at").eq("id", id).maybeSingle();
  if (!e) throw new Error("El enlace no existe.");
  await requireAdminOf(uid, e.colegio_id as string);
  if (e.revoked_at) return { ok: true };
  const { error } = await db
    .from("invitaciones_enlace")
    .update({ revoked_at: new Date().toISOString(), revoked_by: uid })
    .eq("id", id);
  if (error) throw new Error("No se pudo revocar el enlace.");
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Página pública del enlace (/unirse/$token)
// ---------------------------------------------------------------------------------------------
export async function verEnlaceDocentesImpl(token: string) {
  const e = await enlacePorToken(token);
  if (!e) return { estado: "invalido" as const };
  const c = await colegioActivo(e.colegio_id);
  if (!c) return { estado: "invalido" as const };
  const estado = estadoEnlace(e);
  if (estado !== "vigente") return { estado };
  return {
    estado,
    expires_at: e.expires_at,
    colegio: { nombre: c.nombre, slug: c.slug, logo_url: c.logo_url },
  };
}

async function enlaceVigente(token: string) {
  const e = await enlacePorToken(token);
  if (!e) throw new Error("La invitación no es válida.");
  const estado = estadoEnlace(e);
  if (estado === "revocado") throw new Error("Esta invitación fue revocada por el colegio.");
  if (estado === "vencido") throw new Error("Esta invitación venció. Pide un enlace nuevo al colegio.");
  const c = await colegioActivo(e.colegio_id);
  if (!c) throw new Error("La invitación no es válida.");
  return { enlace: e, colegio: c };
}

/**
 * Cuenta nueva desde el enlace. Se crea sin confirmar y se envía el correo de activación: el
 * rol de docente se otorga recién al aceptar con la sesión iniciada (correo verificado), así
 * nadie puede usar el enlace con un correo ajeno.
 */
export async function registrarDocenteConEnlaceImpl(args: {
  token: string;
  nombre: string;
  email: string;
  password: string;
  origen: string;
}) {
  await enlaceVigente(args.token);
  const email = args.email.trim().toLowerCase();
  if (await findUserByEmail(email)) {
    return { estado: "cuenta_existente" as const };
  }
  const { error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: args.password,
    email_confirm: false,
    user_metadata: { full_name: args.nombre.trim() },
  });
  if (error) {
    console.error("registrarDocenteConEnlace createUser", error.message);
    throw new Error("No se pudo crear la cuenta. Revisa el correo e inténtalo de nuevo.");
  }
  const { error: errCorreo } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${args.origen.replace(/\/+$/, "")}/unirse/${args.token}` },
  });
  if (errCorreo) console.warn("registrarDocenteConEnlace resend", errCorreo.message);
  return { estado: "activacion_enviada" as const, email };
}

/** Reenvía el correo de activación de una cuenta creada con el enlace y aún sin confirmar. */
export async function reenviarActivacionDocenteImpl(token: string, emailInput: string, origen: string) {
  await enlaceVigente(token);
  const email = emailInput.trim().toLowerCase();
  const { error } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${origen.replace(/\/+$/, "")}/unirse/${token}` },
  });
  if (error) throw new Error("No se pudo reenviar el correo. Espera unos minutos e inténtalo de nuevo.");
  return { ok: true };
}

/**
 * Acepta la invitación con la sesión iniciada: rol «docente» en el colegio del enlace, sin
 * duplicar membresías (si ya pertenece al colegio con cualquier rol, no se agrega otro).
 */
export async function aceptarEnlaceDocentesImpl(token: string, accessToken: string) {
  const { enlace, colegio } = await enlaceVigente(token);
  const uid = await uidFromToken(accessToken);
  const { data: u, error: uErr } = await supabaseAdmin.auth.admin.getUserById(uid);
  if (uErr || !u.user) throw new Error("No se pudo validar tu cuenta.");
  if (!u.user.email_confirmed_at) {
    throw new Error("Primero confirma tu correo con el enlace que te enviamos.");
  }
  const email = (u.user.email ?? "").trim().toLowerCase();

  const { data: roles, error: rErr } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", uid)
    .eq("colegio_id", colegio.id);
  if (rErr) throw new Error("No se pudo revisar tu membresía.");
  const rolesPrevios = (roles ?? []).map((r) => r.role as string);
  const resultado: "vinculado" | "ya_miembro" = rolesPrevios.length ? "ya_miembro" : "vinculado";

  if (resultado === "vinculado") {
    const { error } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: uid, colegio_id: colegio.id, role: "docente" } as never, {
        onConflict: "user_id,colegio_id,role",
        ignoreDuplicates: true,
      });
    if (error) throw new Error("No se pudo vincular tu cuenta al colegio.");
    // Ficha de docente ya registrada en el colegio con este correo (verificado): se vincula.
    if (email) {
      await supabaseAdmin
        .from("docentes")
        .update({ user_id: uid, invited_email: null } as never)
        .eq("colegio_id", colegio.id)
        .is("user_id", null)
        .ilike("invited_email", email);
      await supabaseAdmin
        .from("docentes")
        .update({ user_id: uid } as never)
        .eq("colegio_id", colegio.id)
        .is("user_id", null)
        .filter("ficha->>email", "ilike", email);
    }
  }
  // Llega directo a este colegio.
  await supabaseAdmin.from("profiles").update({ colegio_id: colegio.id } as never).eq("user_id", uid);

  const { data: nuevo } = await db
    .from("invitaciones_enlace_usos")
    .upsert(
      { enlace_id: enlace.id, user_id: uid, colegio_id: colegio.id, resultado },
      { onConflict: "enlace_id,user_id", ignoreDuplicates: true },
    )
    .select("id");
  if (nuevo && nuevo.length) {
    const { count } = await db
      .from("invitaciones_enlace_usos")
      .select("id", { count: "exact", head: true })
      .eq("enlace_id", enlace.id);
    await db
      .from("invitaciones_enlace")
      .update({ usos: count ?? enlace.usos + 1, ultimo_uso_at: new Date().toISOString() })
      .eq("id", enlace.id);
  }
  return { slug: colegio.slug, colegio: colegio.nombre, resultado, rolesPrevios };
}
