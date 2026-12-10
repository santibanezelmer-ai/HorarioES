import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  ESTADOS_MATRICULA_EXCLUIDOS,
  mismoCorreo,
  patronContiene,
  textoContieneCorreo,
} from "@/lib/correo-exacto";

// Búsquedas por correo EXACTO compartidas por el portal de apoderados, la selección de colegio y
// la vinculación de docentes. Ver reglas en src/lib/correo-exacto.ts.

type Admin = typeof supabaseAdmin;

/**
 * Matrículas cuyo apoderado titular o suplente es EXACTAMENTE este correo.
 * Dos consultas separadas (sin `.or()` armado con texto), prefiltro `ilike` con comodines
 * escapados y confirmación final con `mismoCorreo`.
 */
export async function matriculasDelCorreo(
  db: Admin,
  email: string,
  colegioId: string | null,
  columnas: string,
): Promise<any[]> {
  const cols = `id, colegio_id, estado, alumno_id, apoderado_titular_email, apoderado_suplente_email, ${columnas}`;
  const filas = new Map<string, any>();
  for (const campo of ["apoderado_titular_email", "apoderado_suplente_email"] as const) {
    let q = db.from("matriculas").select(cols).ilike(campo, patronContiene(email));
    if (colegioId) q = q.eq("colegio_id", colegioId);
    const { data, error } = await q;
    if (error) {
      console.error("[apoderados.server] Error consultando matrículas:", error.message);
      continue;
    }
    for (const m of (data ?? []) as any[]) {
      if (mismoCorreo(m[campo], email)) filas.set(m.id, m);
    }
  }
  return [...filas.values()];
}

/**
 * Estudiantes cuyo campo libre `alumnos.apoderado` contiene este correo como dirección completa
 * (no como subcadena). Siempre dentro de un colegio, salvo en la activación de cuenta.
 */
export async function alumnosPorCampoApoderado(
  db: Admin,
  email: string,
  colegioId: string | null,
): Promise<any[]> {
  let q = db
    .from("alumnos")
    .select("id, nombres, apellidos, rut, numero_lista, curso_id, colegio_id, apoderado")
    .ilike("apoderado", patronContiene(email));
  if (colegioId) q = q.eq("colegio_id", colegioId);
  const { data, error } = await q;
  if (error) {
    console.error("[apoderados.server] Error consultando alumnos:", error.message);
    return [];
  }
  return ((data ?? []) as any[]).filter((a) => textoContieneCorreo(a.apoderado, email));
}

/** true si el correo es apoderado (titular o suplente) de una matrícula no excluida del colegio,
 *  o figura exacto en la ficha de un estudiante del colegio. */
export async function esApoderadoDelColegio(
  db: Admin,
  email: string,
  colegioId: string,
): Promise<boolean> {
  const mats = (await matriculasDelCorreo(db, email, colegioId, "created_at")).filter(
    (m) =>
      m.colegio_id === colegioId &&
      !(ESTADOS_MATRICULA_EXCLUIDOS as readonly string[]).includes(m.estado),
  );
  if (mats.length > 0) return true;
  const als = await alumnosPorCampoApoderado(db, email, colegioId);
  return als.some((a) => a.colegio_id === colegioId);
}

/**
 * Docentes cuyo correo de invitación o de ficha es EXACTAMENTE este correo.
 * `colegioId` null busca en todos los colegios. Devuelve también por qué campo coincidió.
 */
export async function docentesConCorreo(
  db: Admin,
  email: string,
  colegioId: string | null,
): Promise<Array<{ id: string; colegio_id: string; user_id: string | null; por: "invitacion" | "ficha" }>> {
  const out = new Map<string, { id: string; colegio_id: string; user_id: string | null; por: "invitacion" | "ficha" }>();

  let qi = db
    .from("docentes")
    .select("id, colegio_id, user_id, invited_email")
    .ilike("invited_email", patronContiene(email));
  if (colegioId) qi = qi.eq("colegio_id", colegioId);
  const { data: porInv } = await qi;
  for (const d of (porInv ?? []) as any[]) {
    if (mismoCorreo(d.invited_email, email)) {
      out.set(d.id, { id: d.id, colegio_id: d.colegio_id, user_id: d.user_id, por: "invitacion" });
    }
  }

  let qf = db
    .from("docentes")
    .select("id, colegio_id, user_id, ficha")
    .filter("ficha->>email", "ilike", patronContiene(email));
  if (colegioId) qf = qf.eq("colegio_id", colegioId);
  const { data: porFicha } = await qf;
  for (const d of (porFicha ?? []) as any[]) {
    if (!out.has(d.id) && mismoCorreo(d.ficha?.email, email)) {
      out.set(d.id, { id: d.id, colegio_id: d.colegio_id, user_id: d.user_id, por: "ficha" });
    }
  }
  return [...out.values()];
}
