// Vinculación automática de cuentas por correo (docentes, invitaciones, familias).
//
// Reglas:
//  1. Solo se vincula con un correo CONFIRMADO (la persona demostró ser dueña de la casilla).
//  2. Se compara el correo completo y exacto (ver correo-coincidencia.ts).
//  3. Una ficha docente ya vinculada a OTRA cuenta no se reasigna automáticamente: cambiar un
//     vínculo existente es una acción explícita de la administración del colegio.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filtroOrCorreo,
  mismoCorreo,
  normalizarCorreo,
  patronCandidatoEnTexto,
  patronIlike,
  textoContieneCorreo,
} from "@/lib/correo-coincidencia";

/** Correo de la cuenta, normalizado, solo si está confirmado. Si no, null. */
export async function correoConfirmado(uid: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(uid);
  const u = data?.user;
  if (error || !u?.email || !u.email_confirmed_at) return null;
  return normalizarCorreo(u.email);
}

export interface InvitacionPendiente {
  id: string;
  colegio_id: string;
  role: string;
}

/** Invitaciones vigentes y sin aceptar para ese correo exacto (opcionalmente de un colegio). */
export async function invitacionesPendientes(
  correo: string,
  colegioId?: string,
): Promise<InvitacionPendiente[]> {
  let q = supabaseAdmin
    .from("invitaciones")
    .select("id, colegio_id, role, email")
    .ilike("email", patronIlike(normalizarCorreo(correo)))
    .is("accepted_at", null)
    .gt("expires_at", new Date().toISOString());
  if (colegioId) q = q.eq("colegio_id", colegioId);
  const { data, error } = await q.order("created_at", { ascending: false });
  if (error) throw new Error("No se pudieron revisar las invitaciones.");
  return (data ?? [])
    .filter((i) => mismoCorreo(i.email, correo))
    .map((i) => ({ id: i.id, colegio_id: i.colegio_id, role: i.role as string }));
}

export interface FichaDocenteVinculable {
  id: string;
  colegio_id: string;
  /** true si la ficha estaba sin cuenta y se vinculó ahora. */
  nueva: boolean;
}

/**
 * Fichas docentes cuyo correo (invitado o de la ficha) es exactamente `correo` y que están sin
 * cuenta o ya son de `uid`. Las que estaban sin cuenta se vinculan a `uid`. Nunca toca fichas de
 * otra cuenta.
 */
export async function vincularFichasDocente(
  uid: string,
  correo: string,
  colegioId?: string,
): Promise<FichaDocenteVinculable[]> {
  let q = supabaseAdmin
    .from("docentes")
    .select("id, colegio_id, user_id, invited_email, ficha")
    .or(filtroOrCorreo(["invited_email", "ficha->>email"], correo));
  if (colegioId) q = q.eq("colegio_id", colegioId);
  const { data, error } = await q;
  if (error) throw new Error("No se pudieron revisar las fichas docentes.");

  const propias = (data ?? []).filter((d) => {
    const fichaEmail = (d.ficha as { email?: string } | null)?.email;
    const coincide = mismoCorreo(d.invited_email, correo) || mismoCorreo(fichaEmail, correo);
    return coincide && (d.user_id === null || d.user_id === uid);
  });

  const sinCuenta = propias.filter((d) => d.user_id === null).map((d) => d.id);
  const vinculadas = new Set<string>();
  if (sinCuenta.length > 0) {
    // .is("user_id", null): si otra sesión la vinculó entre la lectura y esta escritura, no se pisa.
    const { data: upd, error: updErr } = await supabaseAdmin
      .from("docentes")
      .update({ user_id: uid } as never)
      .in("id", sinCuenta)
      .is("user_id", null)
      .select("id");
    if (updErr) throw new Error("No se pudo vincular la ficha docente.");
    for (const r of upd ?? []) vinculadas.add((r as { id: string }).id);
  }

  return propias
    .filter((d) => d.user_id === uid || vinculadas.has(d.id))
    .map((d) => ({ id: d.id, colegio_id: d.colegio_id, nueva: vinculadas.has(d.id) }));
}

/** true si el correo exacto figura como apoderado (matrícula o ficha del alumno) en el colegio. */
export async function esCorreoDeFamilia(correo: string, colegioId: string): Promise<boolean> {
  const { data: mats } = await supabaseAdmin
    .from("matriculas")
    .select("apoderado_titular_email, apoderado_suplente_email")
    .eq("colegio_id", colegioId)
    .or(filtroOrCorreo(["apoderado_titular_email", "apoderado_suplente_email"], correo))
    .limit(50);
  if (
    (mats ?? []).some(
      (m) =>
        mismoCorreo(m.apoderado_titular_email, correo) ||
        mismoCorreo(m.apoderado_suplente_email, correo),
    )
  ) {
    return true;
  }
  const { data: als } = await supabaseAdmin
    .from("alumnos")
    .select("apoderado")
    .eq("colegio_id", colegioId)
    .ilike("apoderado", patronCandidatoEnTexto(correo))
    .limit(200);
  return (als ?? []).some((a) => textoContieneCorreo(a.apoderado, correo));
}

export interface MatriculaFamilia {
  colegio_id: string;
  alumno_id: string | null;
  estudiante_rut: string | null;
  apoderado_titular_nombres: string | null;
  apoderado_titular_apellidos: string | null;
}

export interface AlumnoFamilia {
  id: string;
  colegio_id: string;
  rut: string | null;
}

/**
 * Matrículas y alumnos donde `correo` figura EXACTAMENTE como apoderado (titular o suplente de la
 * matrícula, o dentro del campo «apoderado» de la ficha del alumno). Opcionalmente de un colegio.
 */
export async function vinculosFamilia(
  correo: string,
  colegioId?: string | null,
): Promise<{ matriculas: MatriculaFamilia[]; alumnos: AlumnoFamilia[] }> {
  let mq = supabaseAdmin
    .from("matriculas")
    .select(
      "colegio_id, alumno_id, estudiante_rut, apoderado_titular_nombres, apoderado_titular_apellidos, apoderado_titular_email, apoderado_suplente_email",
    )
    .or(filtroOrCorreo(["apoderado_titular_email", "apoderado_suplente_email"], correo))
    // Igual que la regla C1 de la base: una matrícula rechazada, retirada o en borrador no da acceso.
    .not("estado", "in", "(rechazada,retirada,borrador)")
    .limit(500);
  if (colegioId) mq = mq.eq("colegio_id", colegioId);
  let aq = supabaseAdmin
    .from("alumnos")
    .select("id, colegio_id, rut, apoderado")
    .ilike("apoderado", patronCandidatoEnTexto(correo))
    .limit(500);
  if (colegioId) aq = aq.eq("colegio_id", colegioId);
  const [{ data: mats, error: mErr }, { data: als, error: aErr }] = await Promise.all([mq, aq]);
  if (mErr || aErr) throw new Error("No se pudieron revisar los datos del apoderado.");
  return {
    matriculas: (mats ?? [])
      .filter(
        (m) =>
          mismoCorreo(m.apoderado_titular_email, correo) ||
          mismoCorreo(m.apoderado_suplente_email, correo),
      )
      .map((m) => ({
        colegio_id: m.colegio_id,
        alumno_id: m.alumno_id,
        estudiante_rut: m.estudiante_rut,
        apoderado_titular_nombres: m.apoderado_titular_nombres,
        apoderado_titular_apellidos: m.apoderado_titular_apellidos,
      })),
    alumnos: (als ?? [])
      .filter((a) => textoContieneCorreo(a.apoderado, correo))
      .map((a) => ({ id: a.id, colegio_id: a.colegio_id, rut: a.rut })),
  };
}
