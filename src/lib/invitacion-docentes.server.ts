// Enlace general de inscripción de docentes (por colegio, reutilizable, con vencimiento y
// revocable). Quien lo abre se registra con sus datos (nombre, RUN, correo verificado) o inicia
// sesión y envía una SOLICITUD; el administrador la aprueba (rol «docente», nunca otro) o la
// rechaza. Tablas: invitaciones_enlace y solicitudes_docente (solo service role; migraciones
// 20261211130000 y 20261211140000). Las invitaciones por correo siguen igual (tenant.server.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdminOf, uidFromToken } from "@/lib/tenant.server";
import { cleanRut, formatRut, validateRut } from "@/lib/rut";
import { registrarEnvio, resultadoAuth, sitioPublico } from "@/lib/correo.server";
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

interface ColegioEnlace {
  id: string;
  nombre: string;
  slug: string;
  logo_url: string | null;
  activo: boolean;
}

/** Enlace y su colegio en UNA consulta (antes eran dos seguidas). */
async function enlaceConColegio(token: string): Promise<{ enlace: FilaEnlace; colegio: ColegioEnlace | null } | null> {
  if (!TOKEN_ENLACE_RE.test(token)) return null;
  const { data, error } = await db
    .from("invitaciones_enlace")
    .select(`${COLUMNAS}, colegios(id, nombre, slug, logo_url, activo)`)
    .eq("token", token)
    .maybeSingle();
  if (error) throw new Error("No se pudo leer la invitación.");
  if (!data) return null;
  const { colegios, ...enlace } = data as unknown as FilaEnlace & {
    colegios: ColegioEnlace | ColegioEnlace[] | null;
  };
  // Relación muchos-a-uno: PostgREST entrega un objeto (los tipos genéricos dicen arreglo).
  const c = Array.isArray(colegios) ? (colegios[0] ?? null) : colegios;
  return { enlace, colegio: c && c.activo ? c : null };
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
  const [{ data: enlaces, error }, { data: sols }] = await Promise.all([
    db
      .from("invitaciones_enlace")
      .select(COLUMNAS)
      .eq("colegio_id", colegioId)
      .order("created_at", { ascending: false })
      .limit(50),
    db.from("solicitudes_docente").select("enlace_id, estado").eq("colegio_id", colegioId).limit(2000),
  ]);
  if (error) throw new Error("No se pudieron leer los enlaces.");
  return ((enlaces ?? []) as FilaEnlace[]).map((e) => {
    const propias = (sols ?? []).filter((x) => x.enlace_id === e.id);
    return {
      ...e,
      estado: estadoEnlace(e) as EstadoEnlace,
      solicitudes: propias.length,
      pendientes: propias.filter((x) => x.estado === "pendiente").length,
    };
  });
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
  const r = await enlaceConColegio(token);
  if (!r || !r.colegio) return { estado: "invalido" as const };
  const { enlace: e, colegio: c } = r;
  const estado = estadoEnlace(e);
  if (estado !== "vigente") return { estado };
  return {
    estado,
    expires_at: e.expires_at,
    colegio: { nombre: c.nombre, slug: c.slug, logo_url: c.logo_url },
  };
}

async function enlaceVigente(token: string) {
  const r = await enlaceConColegio(token);
  if (!r || !r.colegio) throw new Error("La invitación no es válida.");
  const estado = estadoEnlace(r.enlace);
  if (estado === "revocado") throw new Error("Esta invitación fue revocada por el colegio.");
  if (estado === "vencido") throw new Error("Esta invitación venció. Pide un enlace nuevo al colegio.");
  return { enlace: r.enlace, colegio: r.colegio };
}

function esCorreoExistente(e: { message?: string; code?: string; status?: number }) {
  return e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(e.message ?? "");
}

/**
 * Cuenta nueva desde el enlace. Se crea sin confirmar y se envía el correo de activación: el
 * rol de docente se otorga recién al aceptar con la sesión iniciada (correo verificado), así
 * nadie puede usar el enlace con un correo ajeno.
 */
export async function registrarDocenteConEnlaceImpl(args: {
  token: string;
  nombre: string;
  run: string;
  email: string;
  password: string;
  origen: string;
}) {
  if (!validateRut(args.run)) throw new Error("El RUN no es válido.");
  const { colegio } = await enlaceVigente(args.token);
  const email = args.email.trim().toLowerCase();
  // Sin recorrer la lista de usuarios: Auth rechaza el correo repetido y eso basta para no duplicar.
  const { error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: args.password,
    email_confirm: false,
    user_metadata: { full_name: args.nombre.trim(), run: formatRut(args.run) },
  });
  if (error && esCorreoExistente(error)) return { estado: "cuenta_existente" as const };
  if (error) {
    console.error("registrarDocenteConEnlace createUser", error.message);
    throw new Error("No se pudo crear la cuenta. Revisa el correo e inténtalo de nuevo.");
  }
  const { error: errCorreo } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${sitioPublico(args.origen)}/unirse/${args.token}` },
  });
  const envio = resultadoAuth(errCorreo);
  await registrarEnvio({ colegioId: colegio.id, tipo: "confirmacion_cuenta", destinatario: email, proveedor: "supabase_auth", resultado: envio, referencia: "unirse" });
  if (errCorreo) {
    console.warn("registrarDocenteConEnlace resend", errCorreo.code, errCorreo.message);
    // La cuenta quedó creada, pero el correo no salió: se informa sin fingir que se envió.
    return { estado: "correo_no_enviado" as const, email, motivo: envio.error };
  }
  return { estado: "activacion_enviada" as const, email };
}

/** Reenvía el correo de activación de una cuenta creada con el enlace y aún sin confirmar. */
export async function reenviarActivacionDocenteImpl(token: string, emailInput: string, origen: string) {
  const { colegio } = await enlaceVigente(token);
  const email = emailInput.trim().toLowerCase();
  const { error } = await supabaseAdmin.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${sitioPublico(origen)}/unirse/${token}` },
  });
  const envio = resultadoAuth(error);
  await registrarEnvio({ colegioId: colegio.id, tipo: "reenvio_activacion", destinatario: email, proveedor: "supabase_auth", resultado: envio, referencia: "unirse" });
  if (error) {
    console.warn("reenviarActivacionDocente", error.code, error.message);
    throw new Error(
      error.code === "over_email_send_rate_limit" || error.status === 429
        ? "Se alcanzó el límite de correos por hora. Inténtalo más tarde o avisa al colegio."
        : "No se pudo enviar el correo de verificación. Avisa al colegio para que revise la configuración de correo.",
    );
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Solicitud del docente (sesión iniciada y correo verificado)
// ---------------------------------------------------------------------------------------------
type EstadoSolicitud = "pendiente" | "aprobada" | "rechazada";

async function usuarioVerificado(accessToken: string) {
  const uid = await uidFromToken(accessToken);
  const { data: u, error } = await supabaseAdmin.auth.admin.getUserById(uid);
  if (error || !u.user) throw new Error("No se pudo validar tu cuenta.");
  return {
    uid,
    email: (u.user.email ?? "").trim().toLowerCase(),
    verificado: !!u.user.email_confirmed_at,
    meta: (u.user.user_metadata ?? {}) as { full_name?: string; run?: string },
  };
}

async function rolesEnColegio(uid: string, colegioId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", uid)
    .eq("colegio_id", colegioId);
  if (error) throw new Error("No se pudo revisar tu membresía.");
  return (data ?? []).map((r) => r.role as string);
}

async function ultimaSolicitud(uid: string, colegioId: string) {
  const { data } = await db
    .from("solicitudes_docente")
    .select("id, estado, created_at, motivo_rechazo")
    .eq("colegio_id", colegioId)
    .eq("user_id", uid)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0] ?? null) as
    | { id: string; estado: EstadoSolicitud; created_at: string; motivo_rechazo: string | null }
    | null;
}

/** Estado del docente frente al colegio del enlace (para la página /unirse). */
export async function miSolicitudDocenteImpl(token: string, accessToken: string) {
  const [{ colegio }, yo] = await Promise.all([enlaceVigente(token), usuarioVerificado(accessToken)]);
  const [roles, sol] = await Promise.all([rolesEnColegio(yo.uid, colegio.id), ultimaSolicitud(yo.uid, colegio.id)]);
  return {
    verificado: yo.verificado,
    miembro: roles.length > 0,
    solicitud: sol ? { estado: sol.estado, fecha: sol.created_at } : null,
    sugerido: { nombre: yo.meta.full_name ?? "", run: yo.meta.run ?? "" },
    slug: colegio.slug,
  };
}

/**
 * Envía la solicitud de incorporación al colegio del enlace. No otorga roles: queda pendiente
 * hasta que un administrador la apruebe. Sin duplicados: una sola pendiente por persona.
 */
export async function solicitarIncorporacionImpl(args: {
  token: string;
  accessToken: string;
  nombre: string;
  run: string;
}) {
  if (!validateRut(args.run)) throw new Error("El RUN no es válido.");
  const [{ enlace, colegio }, yo] = await Promise.all([
    enlaceVigente(args.token),
    usuarioVerificado(args.accessToken),
  ]);
  if (!yo.verificado) throw new Error("Primero confirma tu correo con el enlace que te enviamos.");
  const [roles, previa] = await Promise.all([
    rolesEnColegio(yo.uid, colegio.id),
    ultimaSolicitud(yo.uid, colegio.id),
  ]);
  if (roles.length) {
    return { estado: "ya_miembro" as const, slug: colegio.slug, colegio: colegio.nombre };
  }
  if (previa?.estado === "pendiente") {
    return { estado: "ya_pendiente" as const, slug: colegio.slug, colegio: colegio.nombre };
  }
  if (previa?.estado === "rechazada") {
    return { estado: "rechazada" as const, slug: colegio.slug, colegio: colegio.nombre };
  }
  const { error } = await db.from("solicitudes_docente").insert({
    colegio_id: colegio.id,
    enlace_id: enlace.id,
    user_id: yo.uid,
    nombre: args.nombre.trim(),
    run: formatRut(args.run),
    email: yo.email,
    role: "docente",
  });
  if (error) {
    // Índice único de pendientes: otra pestaña acaba de enviar la misma solicitud.
    if (/duplicate|unique/i.test(error.message)) {
      return { estado: "ya_pendiente" as const, slug: colegio.slug, colegio: colegio.nombre };
    }
    throw new Error("No se pudo enviar la solicitud.");
  }
  await db
    .from("invitaciones_enlace")
    .update({ usos: enlace.usos + 1, ultimo_uso_at: new Date().toISOString() })
    .eq("id", enlace.id);
  return { estado: "enviada" as const, slug: colegio.slug, colegio: colegio.nombre };
}

// ---------------------------------------------------------------------------------------------
// Revisión del administrador
// ---------------------------------------------------------------------------------------------
const normalizarNombre = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

interface FichaDocente {
  id: string;
  nombre: string;
  user_id: string | null;
  invited_email: string | null;
  ficha: { rut?: string; email?: string } | null;
}

/** Ficha de docente del colegio que corresponde a la solicitud (RUN, correo o nombre). */
function fichaSugerida(
  s: { run: string; email: string; nombre: string },
  fichas: FichaDocente[],
): FichaDocente | null {
  const libres = fichas.filter((f) => !f.user_id);
  const run = cleanRut(s.run);
  return (
    libres.find((f) => run && cleanRut(f.ficha?.rut) === run) ??
    libres.find(
      (f) =>
        (f.invited_email ?? "").toLowerCase() === s.email ||
        (f.ficha?.email ?? "").trim().toLowerCase() === s.email,
    ) ??
    libres.find((f) => normalizarNombre(f.nombre) === normalizarNombre(s.nombre)) ??
    null
  );
}

export async function listarSolicitudesDocentesImpl(accessToken: string, colegioId: string) {
  const uid = await uidFromToken(accessToken);
  await requireAdminOf(uid, colegioId);
  const [{ data: sols, error }, { data: fichas }] = await Promise.all([
    db
      .from("solicitudes_docente")
      .select("id, nombre, run, email, estado, created_at, resuelta_at, motivo_rechazo, docente_id")
      .eq("colegio_id", colegioId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabaseAdmin
      .from("docentes")
      .select("id, nombre, user_id, invited_email, ficha")
      .eq("colegio_id", colegioId)
      .order("nombre"),
  ]);
  if (error) throw new Error("No se pudieron leer las solicitudes.");
  const lista = (fichas ?? []) as unknown as FichaDocente[];
  return {
    solicitudes: (sols ?? []).map((s) => ({
      ...(s as {
        id: string;
        nombre: string;
        run: string;
        email: string;
        estado: EstadoSolicitud;
        created_at: string;
        resuelta_at: string | null;
        motivo_rechazo: string | null;
        docente_id: string | null;
      }),
      sugerida: s.estado === "aprobada" ? null : (fichaSugerida(s as never, lista)?.id ?? null),
    })),
    // Fichas sin cuenta, para vincular al aprobar
    fichasLibres: lista
      .filter((f) => !f.user_id)
      .map((f) => ({ id: f.id, nombre: f.nombre, rut: f.ficha?.rut ?? "" })),
  };
}

export type VinculoFicha = { tipo: "existente"; docenteId: string } | { tipo: "nueva" } | { tipo: "ninguna" };

export async function aprobarSolicitudDocenteImpl(accessToken: string, id: string, vinculo: VinculoFicha) {
  const uid = await uidFromToken(accessToken);
  const { data: s } = await db
    .from("solicitudes_docente")
    .select("id, colegio_id, user_id, nombre, run, email, estado")
    .eq("id", id)
    .maybeSingle();
  if (!s) throw new Error("La solicitud no existe.");
  await requireAdminOf(uid, s.colegio_id as string);
  if (s.estado === "aprobada") return { ok: true, yaAprobada: true };
  const colegioId = s.colegio_id as string;
  const docenteUid = s.user_id as string;

  // Rol «docente» (único rol que otorga este flujo). Si ya es miembro, no se agrega otro.
  if (!(await rolesEnColegio(docenteUid, colegioId)).length) {
    const { error } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: docenteUid, colegio_id: colegioId, role: "docente" } as never, {
        onConflict: "user_id,colegio_id,role",
        ignoreDuplicates: true,
      });
    if (error) throw new Error("No se pudo asignar el rol de docente.");
  }

  // Ficha de docente: la que ya tenga esta cuenta, la elegida o una nueva (sin duplicar).
  let docenteId: string | null = null;
  const { data: propia } = await supabaseAdmin
    .from("docentes")
    .select("id")
    .eq("colegio_id", colegioId)
    .eq("user_id", docenteUid)
    .limit(1);
  if (propia?.length) {
    docenteId = propia[0].id;
  } else if (vinculo.tipo === "existente") {
    const { data: f } = await supabaseAdmin
      .from("docentes")
      .select("id, user_id, ficha")
      .eq("id", vinculo.docenteId)
      .eq("colegio_id", colegioId)
      .maybeSingle();
    if (!f) throw new Error("La ficha elegida no pertenece al colegio.");
    if (f.user_id && f.user_id !== docenteUid) throw new Error("La ficha elegida ya está vinculada a otra cuenta.");
    const ficha = { ...((f.ficha as Record<string, unknown>) ?? {}) };
    if (!ficha.rut) ficha.rut = s.run;
    if (!ficha.email) ficha.email = s.email;
    await supabaseAdmin
      .from("docentes")
      .update({ user_id: docenteUid, invited_email: null, ficha } as never)
      .eq("id", f.id);
    docenteId = f.id;
  } else if (vinculo.tipo === "nueva") {
    const { data: nueva, error } = await supabaseAdmin
      .from("docentes")
      .insert({ colegio_id: colegioId, nombre: s.nombre, user_id: docenteUid, ficha: { rut: s.run, email: s.email } } as never)
      .select("id")
      .single();
    if (error) throw new Error("No se pudo crear la ficha del docente.");
    docenteId = (nueva as { id: string }).id;
  }

  await supabaseAdmin
    .from("profiles")
    .update({ colegio_id: colegioId } as never)
    .eq("user_id", docenteUid)
    .is("colegio_id", null);

  await db
    .from("solicitudes_docente")
    .update({
      estado: "aprobada",
      docente_id: docenteId,
      motivo_rechazo: null,
      resuelta_por: uid,
      resuelta_at: new Date().toISOString(),
    })
    .eq("id", id);
  return { ok: true, yaAprobada: false };
}

export async function rechazarSolicitudDocenteImpl(accessToken: string, id: string, motivo: string) {
  const uid = await uidFromToken(accessToken);
  const { data: s } = await db.from("solicitudes_docente").select("colegio_id, estado").eq("id", id).maybeSingle();
  if (!s) throw new Error("La solicitud no existe.");
  await requireAdminOf(uid, s.colegio_id as string);
  if (s.estado !== "pendiente") throw new Error("Solo se pueden rechazar solicitudes pendientes.");
  await db
    .from("solicitudes_docente")
    .update({
      estado: "rechazada",
      motivo_rechazo: motivo.trim() || null,
      resuelta_por: uid,
      resuelta_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("estado", "pendiente");
  return { ok: true };
}
