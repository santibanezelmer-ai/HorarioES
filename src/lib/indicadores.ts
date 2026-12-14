// Capa compartida de indicadores institucionales (Etapa 2 · F4.1).
// Consume exclusivamente las 7 vistas SQL con security_invoker = on creadas en
// 20261212120000_etapa2_f41_vistas_indicadores.sql.
// Criterios obligatorios:
//   - Asistencia diferenciada: efectiva (presente + atrasado) vs puntual (solo presente) + atrasos separados.
//   - Rendimiento diferenciado: promedio de calificaciones registradas vs promedio académico por estudiante.
//   - Notas < 4,0 expuestas como evaluaciones insuficientes (no como alertas de repitencia; eso va en F4.2).
//   - Bloques asignados (schedule_slots) separados de horas UTP declaradas (duración de bloque variable).
//   - Las asistencias huérfanas históricas se conservan y se transparentan sin alterar registros.

import { supabase } from "@/integrations/supabase/client";
import { withRetry } from "@/lib/db-retry";
import type { AppRole } from "@/lib/roles";

// ── Tipos de las 7 vistas SQL ──────────────────────────────────────────────────────────────

export interface IndicadorColegioResumen {
  colegio_id: string;
  colegio_nombre: string;
  colegio_tipo: string;
  alumnos_activos: number;
  alumnos_retirados: number;
  alumnos_total: number;
  docentes_total: number;
  docentes_con_cuenta: number;
  docentes_sin_planificacion: number;
  cursos_total: number;
  slots_total: number;
  slots_sin_docente: number;
  pie_bloques_total: number;
  publicaciones_activas: number;
  asist_huerfanas_total: number;
  asist_30d_total: number;
  asist_30d_presentes: number;
  asist_30d_atrasados: number;
  asist_30d_ausentes: number;
  asist_30d_justificados: number;
  asist_30d_huerfanas: number;
  asist_30d_pct_efectiva: number | null;
  asist_30d_pct_puntual: number | null;
  asist_30d_validos_total: number;
  asist_30d_validos_pct_efectiva: number | null;
  asist_30d_validos_pct_puntual: number | null;
  cursos_con_asistencia_hoy: number;
  calif_total: number;
  promedio_calificaciones: number | null;
  evaluaciones_insuficientes_total: number;
  estudiantes_con_notas: number;
  promedio_por_estudiante: number | null;
  calif_30d_total: number;
  promedio_calificaciones_30d: number | null;
  evaluaciones_insuficientes_30d: number;
  estudiantes_con_notas_30d: number;
  promedio_por_estudiante_30d: number | null;
  libro_7d_total: number;
  libro_30d_total: number;
  libro_30d_objetivo_logrado: number;
  cobertura_libro_30d_pct: number | null;
  docentes_con_libro_30d: number;
  cumplimiento_docente_30d_pct: number | null;
  planif_por_revisar: number;
  atrasos_hoy: number;
  atrasos_30d: number;
  retiros_hoy: number;
  retiros_30d: number;
  anotaciones_30d_positivas: number;
  anotaciones_30d_neutras: number;
  anotaciones_30d_negativas: number;
}

export interface IndicadorCursoDiario {
  colegio_id: string;
  curso_id: string;
  curso_nombre: string;
  curso_nivel: string;
  fecha: string;
  asist_total: number;
  presentes: number;
  atrasados: number;
  ausentes: number;
  justificados: number;
  asist_huerfanas: number;
  asist_validos_total: number;
  asist_validos_presentes: number;
  asist_validos_atrasados: number;
  calif_count: number;
  calif_suma: number;
  evaluaciones_insuficientes: number;
  libro_registros: number;
  libro_objetivo_logrado: number;
  atrasos_porteria: number;
  retiros_porteria: number;
  anotaciones_positivas: number;
  anotaciones_neutras: number;
  anotaciones_negativas: number;
}

export interface IndicadorRendimientoEstudiante {
  colegio_id: string;
  curso_id: string | null;
  alumno_id: string;
  fecha: string;
  calif_count: number;
  calif_suma: number;
  evaluaciones_insuficientes: number;
}

export interface IndicadorAsignaturaDiario {
  colegio_id: string;
  asignatura_id: string;
  asignatura_nombre: string;
  asignatura_color: string;
  curso_id: string | null;
  fecha: string;
  calif_count: number;
  calif_suma: number;
  evaluaciones_insuficientes: number;
}

export interface IndicadorCargaDocente {
  colegio_id: string;
  docente_id: string;
  nombre: string;
  color: string;
  tiene_cuenta: boolean;
  bloques_asignados: number;
  bloques_asistente: number;
  horas_utp_declaradas: number | null;
  tiene_horas_utp: boolean;
  libro_30d_registros: number;
  planif_total: number;
}

export interface IndicadorMatricula {
  colegio_id: string;
  colegio_tipo: string;
  total_postulaciones: number;
  pendientes: number;
  solicitadas: number;
  en_revision: number;
  observadas: number;
  verificadas: number;
  aprobadas: number;
  rechazadas: number;
  retiradas: number;
  con_pie: number;
}

export interface IndicadorPlataformaSuperadmin {
  colegio_id: string;
  colegio_nombre: string;
  colegio_tipo: string;
  alumnos_activos: number;
  alumnos_retirados: number;
  docentes_total: number;
  docentes_con_cuenta: number;
  cursos_total: number;
  slots_total: number;
  slots_sin_docente: number;
  asist_30d_total: number;
  asist_30d_pct_efectiva: number | null;
  asist_30d_pct_puntual: number | null;
  asist_huerfanas_total: number;
  calif_total: number;
  promedio_calificaciones: number | null;
  promedio_por_estudiante: number | null;
  evaluaciones_insuficientes_total: number;
  libro_30d_total: number;
  cobertura_libro_30d_pct: number | null;
}

// ── Utilidades de normalización y fechas exactas (Chile) ───────────────────────────────────

const toNum = (v: unknown): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const toNullableNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const roundDec = (v: number, dec: number): number => {
  const f = 10 ** dec;
  return Math.round(v * f) / f;
};

/** Fecha actual en formato ISO YYYY-MM-DD según horario de Chile (America/Santiago). */
export function fechaHoyChile(ahora: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ahora);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

/**
 * Rango exacto de N días incluyendo hoy (`hasta`) y excluyendo fechas futuras.
 * Ejemplo: dias = 7 y hasta = 2026-12-13 → desde = 2026-12-07, hasta = 2026-12-13 (7 días).
 */
export function rangoFechasExacto(
  dias: number,
  hoyISO: string = fechaHoyChile(),
): { desde: string; hasta: string } {
  const n = Math.max(1, Math.floor(dias));
  const [y, m, d] = hoyISO.split("-").map(Number);
  const base = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  base.setUTCDate(base.getUTCDate() - (n - 1));
  return { desde: base.toISOString().slice(0, 10), hasta: hoyISO };
}

// ── Normalizadores de filas PostgREST ──────────────────────────────────────────────────────

function normalizarResumenColegio(r: Record<string, unknown>): IndicadorColegioResumen {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    colegio_nombre: String(r.colegio_nombre ?? ""),
    colegio_tipo: String(r.colegio_tipo ?? "produccion"),
    alumnos_activos: toNum(r.alumnos_activos),
    alumnos_retirados: toNum(r.alumnos_retirados),
    alumnos_total: toNum(r.alumnos_total),
    docentes_total: toNum(r.docentes_total),
    docentes_con_cuenta: toNum(r.docentes_con_cuenta),
    docentes_sin_planificacion: toNum(r.docentes_sin_planificacion),
    cursos_total: toNum(r.cursos_total),
    slots_total: toNum(r.slots_total),
    slots_sin_docente: toNum(r.slots_sin_docente),
    pie_bloques_total: toNum(r.pie_bloques_total),
    publicaciones_activas: toNum(r.publicaciones_activas),
    asist_huerfanas_total: toNum(r.asist_huerfanas_total),
    asist_30d_total: toNum(r.asist_30d_total),
    asist_30d_presentes: toNum(r.asist_30d_presentes),
    asist_30d_atrasados: toNum(r.asist_30d_atrasados),
    asist_30d_ausentes: toNum(r.asist_30d_ausentes),
    asist_30d_justificados: toNum(r.asist_30d_justificados),
    asist_30d_huerfanas: toNum(r.asist_30d_huerfanas),
    asist_30d_pct_efectiva: toNullableNum(r.asist_30d_pct_efectiva),
    asist_30d_pct_puntual: toNullableNum(r.asist_30d_pct_puntual),
    asist_30d_validos_total: toNum(r.asist_30d_validos_total),
    asist_30d_validos_pct_efectiva: toNullableNum(r.asist_30d_validos_pct_efectiva),
    asist_30d_validos_pct_puntual: toNullableNum(r.asist_30d_validos_pct_puntual),
    cursos_con_asistencia_hoy: toNum(r.cursos_con_asistencia_hoy),
    calif_total: toNum(r.calif_total),
    promedio_calificaciones: toNullableNum(r.promedio_calificaciones),
    evaluaciones_insuficientes_total: toNum(r.evaluaciones_insuficientes_total),
    estudiantes_con_notas: toNum(r.estudiantes_con_notas),
    promedio_por_estudiante: toNullableNum(r.promedio_por_estudiante),
    calif_30d_total: toNum(r.calif_30d_total),
    promedio_calificaciones_30d: toNullableNum(r.promedio_calificaciones_30d),
    evaluaciones_insuficientes_30d: toNum(r.evaluaciones_insuficientes_30d),
    estudiantes_con_notas_30d: toNum(r.estudiantes_con_notas_30d),
    promedio_por_estudiante_30d: toNullableNum(r.promedio_por_estudiante_30d),
    libro_7d_total: toNum(r.libro_7d_total),
    libro_30d_total: toNum(r.libro_30d_total),
    libro_30d_objetivo_logrado: toNum(r.libro_30d_objetivo_logrado),
    cobertura_libro_30d_pct: toNullableNum(r.cobertura_libro_30d_pct),
    docentes_con_libro_30d: toNum(r.docentes_con_libro_30d),
    cumplimiento_docente_30d_pct: toNullableNum(r.cumplimiento_docente_30d_pct),
    planif_por_revisar: toNum(r.planif_por_revisar),
    atrasos_hoy: toNum(r.atrasos_hoy),
    atrasos_30d: toNum(r.atrasos_30d),
    retiros_hoy: toNum(r.retiros_hoy),
    retiros_30d: toNum(r.retiros_30d),
    anotaciones_30d_positivas: toNum(r.anotaciones_30d_positivas),
    anotaciones_30d_neutras: toNum(r.anotaciones_30d_neutras),
    anotaciones_30d_negativas: toNum(r.anotaciones_30d_negativas),
  };
}

function normalizarCursoDiario(r: Record<string, unknown>): IndicadorCursoDiario {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    curso_id: String(r.curso_id ?? ""),
    curso_nombre: String(r.curso_nombre ?? ""),
    curso_nivel: String(r.curso_nivel ?? ""),
    fecha: String(r.fecha ?? ""),
    asist_total: toNum(r.asist_total),
    presentes: toNum(r.presentes),
    atrasados: toNum(r.atrasados),
    ausentes: toNum(r.ausentes),
    justificados: toNum(r.justificados),
    asist_huerfanas: toNum(r.asist_huerfanas),
    asist_validos_total: toNum(r.asist_validos_total),
    asist_validos_presentes: toNum(r.asist_validos_presentes),
    asist_validos_atrasados: toNum(r.asist_validos_atrasados),
    calif_count: toNum(r.calif_count),
    calif_suma: toNum(r.calif_suma),
    evaluaciones_insuficientes: toNum(r.evaluaciones_insuficientes),
    libro_registros: toNum(r.libro_registros),
    libro_objetivo_logrado: toNum(r.libro_objetivo_logrado),
    atrasos_porteria: toNum(r.atrasos_porteria),
    retiros_porteria: toNum(r.retiros_porteria),
    anotaciones_positivas: toNum(r.anotaciones_positivas),
    anotaciones_neutras: toNum(r.anotaciones_neutras),
    anotaciones_negativas: toNum(r.anotaciones_negativas),
  };
}

function normalizarRendimientoEst(r: Record<string, unknown>): IndicadorRendimientoEstudiante {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    curso_id: r.curso_id ? String(r.curso_id) : null,
    alumno_id: String(r.alumno_id ?? ""),
    fecha: String(r.fecha ?? ""),
    calif_count: toNum(r.calif_count),
    calif_suma: toNum(r.calif_suma),
    evaluaciones_insuficientes: toNum(r.evaluaciones_insuficientes),
  };
}

function normalizarAsignaturaDiario(r: Record<string, unknown>): IndicadorAsignaturaDiario {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    asignatura_id: String(r.asignatura_id ?? ""),
    asignatura_nombre: String(r.asignatura_nombre ?? ""),
    asignatura_color: String(r.asignatura_color ?? "#64748b"),
    curso_id: r.curso_id ? String(r.curso_id) : null,
    fecha: String(r.fecha ?? ""),
    calif_count: toNum(r.calif_count),
    calif_suma: toNum(r.calif_suma),
    evaluaciones_insuficientes: toNum(r.evaluaciones_insuficientes),
  };
}

function normalizarCargaDocente(r: Record<string, unknown>): IndicadorCargaDocente {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    docente_id: String(r.docente_id ?? ""),
    nombre: String(r.nombre ?? ""),
    color: String(r.color ?? "#64748b"),
    tiene_cuenta: Boolean(r.tiene_cuenta),
    bloques_asignados: toNum(r.bloques_asignados),
    bloques_asistente: toNum(r.bloques_asistente),
    horas_utp_declaradas: toNullableNum(r.horas_utp_declaradas),
    tiene_horas_utp: Boolean(r.tiene_horas_utp),
    libro_30d_registros: toNum(r.libro_30d_registros),
    planif_total: toNum(r.planif_total),
  };
}

function normalizarMatricula(r: Record<string, unknown>): IndicadorMatricula {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    colegio_tipo: String(r.colegio_tipo ?? "produccion"),
    total_postulaciones: toNum(r.total_postulaciones),
    pendientes: toNum(r.pendientes),
    solicitadas: toNum(r.solicitadas),
    en_revision: toNum(r.en_revision),
    observadas: toNum(r.observadas),
    verificadas: toNum(r.verificadas),
    aprobadas: toNum(r.aprobadas),
    rechazadas: toNum(r.rechazadas),
    retiradas: toNum(r.retiradas),
    con_pie: toNum(r.con_pie),
  };
}

function normalizarPlataforma(r: Record<string, unknown>): IndicadorPlataformaSuperadmin {
  return {
    colegio_id: String(r.colegio_id ?? ""),
    colegio_nombre: String(r.colegio_nombre ?? ""),
    colegio_tipo: String(r.colegio_tipo ?? "produccion"),
    alumnos_activos: toNum(r.alumnos_activos),
    alumnos_retirados: toNum(r.alumnos_retirados),
    docentes_total: toNum(r.docentes_total),
    docentes_con_cuenta: toNum(r.docentes_con_cuenta),
    cursos_total: toNum(r.cursos_total),
    slots_total: toNum(r.slots_total),
    slots_sin_docente: toNum(r.slots_sin_docente),
    asist_30d_total: toNum(r.asist_30d_total),
    asist_30d_pct_efectiva: toNullableNum(r.asist_30d_pct_efectiva),
    asist_30d_pct_puntual: toNullableNum(r.asist_30d_pct_puntual),
    asist_huerfanas_total: toNum(r.asist_huerfanas_total),
    calif_total: toNum(r.calif_total),
    promedio_calificaciones: toNullableNum(r.promedio_calificaciones),
    promedio_por_estudiante: toNullableNum(r.promedio_por_estudiante),
    evaluaciones_insuficientes_total: toNum(r.evaluaciones_insuficientes_total),
    libro_30d_total: toNum(r.libro_30d_total),
    cobertura_libro_30d_pct: toNullableNum(r.cobertura_libro_30d_pct),
  };
}

// ── Acceso tipado a vistas sin modificar el cliente protegido ──────────────────────────────

interface VistaQueryBuilder {
  select: (cols: string) => VistaFilterBuilder;
}
interface VistaFilterBuilder extends PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }> {
  eq: (col: string, val: string) => VistaFilterBuilder;
  gte: (col: string, val: string) => VistaFilterBuilder;
  lte: (col: string, val: string) => VistaFilterBuilder;
  order: (col: string, opts?: { ascending?: boolean }) => VistaFilterBuilder;
  maybeSingle: () => PromiseLike<{ data: Record<string, unknown> | null; error: unknown }>;
}

function desdeVista(nombre: string): VistaQueryBuilder {
  return (supabase as unknown as { from: (t: string) => VistaQueryBuilder }).from(nombre);
}

// ── Permisos de vistas coherentes con la matriz SQL de F4.1 ────────────────────────────────

const ROLES_GESTION_ACADEMICA: AppRole[] = ["superadmin", "admin", "direccion", "utp", "editor"];
const ROLES_GESTION_INSTITUCIONAL: AppRole[] = [
  "superadmin",
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "editor",
];

/** ¿Puede ver indicadores institucionales generales (v_indicadores_colegio_resumen)? */
export function puedeVerIndicadoresInstitucionales(roles: ReadonlyArray<AppRole>): boolean {
  return roles.some((r) => ROLES_GESTION_INSTITUCIONAL.includes(r));
}

/** ¿Puede ver indicadores de gestión directiva, carga docente y rendimiento académico? */
export function puedeVerIndicadoresGestionAcademica(roles: ReadonlyArray<AppRole>): boolean {
  return roles.some((r) => ROLES_GESTION_ACADEMICA.includes(r));
}

/** Mensaje seguro para el usuario ante errores de red o consulta (sin exponer SQL ni trazas). */
export function mensajeErrorIndicadores(error: unknown): string {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return "Sin conexión con el servidor. Verifica tu internet e intenta nuevamente.";
  }
  return "No se pudieron cargar los indicadores en este momento. Intenta nuevamente.";
}

// ── Consultas a las 7 vistas SQL ───────────────────────────────────────────────────────────

export async function fetchResumenColegio(
  colegioId: string,
): Promise<IndicadorColegioResumen | null> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_colegio_resumen").select("*").eq("colegio_id", colegioId).maybeSingle(),
  );
  if (res.error) throw res.error;
  if (!res.data) return null;
  return normalizarResumenColegio(res.data);
}

export async function fetchIndicadoresMatricula(
  colegioId: string,
): Promise<IndicadorMatricula | null> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_matricula").select("*").eq("colegio_id", colegioId).maybeSingle(),
  );
  if (res.error) throw res.error;
  if (!res.data) return null;
  return normalizarMatricula(res.data);
}

export async function fetchCursoDiario(
  colegioId: string,
  desde: string,
  hasta: string,
): Promise<IndicadorCursoDiario[]> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_curso_diario")
      .select("*")
      .eq("colegio_id", colegioId)
      .gte("fecha", desde)
      .lte("fecha", hasta),
  );
  if (res.error) throw res.error;
  return (res.data ?? []).map(normalizarCursoDiario);
}

export async function fetchRendimientoEstudiante(
  colegioId: string,
  desde: string,
  hasta: string,
): Promise<IndicadorRendimientoEstudiante[]> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_rendimiento_estudiante")
      .select("*")
      .eq("colegio_id", colegioId)
      .gte("fecha", desde)
      .lte("fecha", hasta),
  );
  if (res.error) throw res.error;
  return (res.data ?? []).map(normalizarRendimientoEst);
}

export async function fetchAsignaturaDiario(
  colegioId: string,
  desde: string,
  hasta: string,
): Promise<IndicadorAsignaturaDiario[]> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_asignatura_diario")
      .select("*")
      .eq("colegio_id", colegioId)
      .gte("fecha", desde)
      .lte("fecha", hasta),
  );
  if (res.error) throw res.error;
  return (res.data ?? []).map(normalizarAsignaturaDiario);
}

export async function fetchCargaDocente(colegioId: string): Promise<IndicadorCargaDocente[]> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_carga_docente")
      .select("*")
      .eq("colegio_id", colegioId)
      .order("nombre", { ascending: true }),
  );
  if (res.error) throw res.error;
  return (res.data ?? []).map(normalizarCargaDocente);
}

export async function fetchPlataformaSuperadmin(): Promise<IndicadorPlataformaSuperadmin[]> {
  const res = await withRetry(() =>
    desdeVista("v_indicadores_plataforma_superadmin")
      .select("*")
      .order("colegio_nombre", { ascending: true }),
  );
  if (res.error) throw res.error;
  return (res.data ?? []).map(normalizarPlataforma);
}

// ── Funciones puras de agregación y consistencia (unit-testables) ──────────────────────────

export interface AsistenciaDiferenciada {
  total: number;
  presentes: number;
  atrasados: number;
  ausentes: number;
  justificados: number;
  huerfanas: number;
  /** (presente + atrasado) / total */
  pctEfectiva: number | null;
  /** presente / total */
  pctPuntual: number | null;
}

export function calcularAsistenciaDiferenciada(input: {
  total: number;
  presentes: number;
  atrasados: number;
  ausentes: number;
  justificados?: number;
  huerfanas?: number;
}): AsistenciaDiferenciada {
  const { total, presentes, atrasados, ausentes, justificados = 0, huerfanas = 0 } = input;
  return {
    total,
    presentes,
    atrasados,
    ausentes,
    justificados,
    huerfanas,
    pctEfectiva: total > 0 ? roundDec(((presentes + atrasados) / total) * 100, 1) : null,
    pctPuntual: total > 0 ? roundDec((presentes / total) * 100, 1) : null,
  };
}

export interface ResumenRendimientoDiferenciado {
  califTotal: number;
  /** Promedio directo de todas las calificaciones registradas. */
  promedioCalificaciones: number | null;
  /** Promedio de los promedios individuales de cada estudiante. */
  promedioPorEstudiante: number | null;
  estudiantesConNotas: number;
  /** Cantidad de calificaciones con nota < 4,0 (indicador, no alerta de repitencia). */
  evaluacionesInsuficientes: number;
}

export function calcularRendimientoDiferenciado(
  filas: ReadonlyArray<Pick<IndicadorRendimientoEstudiante, "alumno_id" | "calif_count" | "calif_suma" | "evaluaciones_insuficientes">>,
): ResumenRendimientoDiferenciado {
  let califTotal = 0;
  let sumaTotal = 0;
  let evaluacionesInsuficientes = 0;
  const porAlumno = new Map<string, { suma: number; count: number }>();

  for (const f of filas) {
    if (f.calif_count <= 0) continue;
    califTotal += f.calif_count;
    sumaTotal += f.calif_suma;
    evaluacionesInsuficientes += f.evaluaciones_insuficientes;
    const prev = porAlumno.get(f.alumno_id) ?? { suma: 0, count: 0 };
    prev.suma += f.calif_suma;
    prev.count += f.calif_count;
    porAlumno.set(f.alumno_id, prev);
  }

  let sumaPromEst = 0;
  let estudiantesConNotas = 0;
  for (const est of porAlumno.values()) {
    if (est.count > 0) {
      sumaPromEst += est.suma / est.count;
      estudiantesConNotas += 1;
    }
  }

  return {
    califTotal,
    promedioCalificaciones: califTotal > 0 ? roundDec(sumaTotal / califTotal, 2) : null,
    promedioPorEstudiante: estudiantesConNotas > 0 ? roundDec(sumaPromEst / estudiantesConNotas, 2) : null,
    estudiantesConNotas,
    evaluacionesInsuficientes,
  };
}

export interface CursoBase {
  id: string;
  nombre: string;
  nivel: string;
}

export interface ResumenCursoRango {
  curso: CursoBase;
  asistencia: AsistenciaDiferenciada;
  atrasosPorteria: number;
  retirosPorteria: number;
  anotacionesNegativas: number;
  califCount: number;
  promedioCalificaciones: number | null;
  promedioPorEstudiante: number | null;
  estudiantesConNotas: number;
  evaluacionesInsuficientes: number;
  libroRegistros: number;
  libroObjetivoLogrado: number;
}

export interface ResumenAcademicoRango {
  porCurso: ResumenCursoRango[];
  globalAsistencia: AsistenciaDiferenciada;
  globalAtrasosPorteria: number;
  globalRendimiento: ResumenRendimientoDiferenciado;
  totalLibro: number;
}

export function agregarCursosPorRango(
  cursos: ReadonlyArray<CursoBase>,
  filasDiarias: ReadonlyArray<IndicadorCursoDiario>,
  filasEstudiantes: ReadonlyArray<IndicadorRendimientoEstudiante>,
): ResumenAcademicoRango {
  const diariasPorCurso = new Map<string, IndicadorCursoDiario[]>();
  for (const f of filasDiarias) {
    const arr = diariasPorCurso.get(f.curso_id) ?? [];
    arr.push(f);
    diariasPorCurso.set(f.curso_id, arr);
  }

  const estPorCurso = new Map<string, IndicadorRendimientoEstudiante[]>();
  for (const e of filasEstudiantes) {
    if (!e.curso_id) continue;
    const arr = estPorCurso.get(e.curso_id) ?? [];
    arr.push(e);
    estPorCurso.set(e.curso_id, arr);
  }

  let gTotal = 0;
  let gPres = 0;
  let gAtr = 0;
  let gAus = 0;
  let gJust = 0;
  let gHuerf = 0;
  let gAtrPorteria = 0;
  let gLibro = 0;

  const porCurso: ResumenCursoRango[] = cursos.map((c) => {
    const dias = diariasPorCurso.get(c.id) ?? [];
    let total = 0;
    let presentes = 0;
    let atrasados = 0;
    let ausentes = 0;
    let justificados = 0;
    let huerfanas = 0;
    let atrasosPorteria = 0;
    let retirosPorteria = 0;
    let anotacionesNegativas = 0;
    let califCount = 0;
    let califSuma = 0;
    let evalInsuf = 0;
    let libroRegistros = 0;
    let libroObjetivoLogrado = 0;

    for (const d of dias) {
      total += d.asist_total;
      presentes += d.presentes;
      atrasados += d.atrasados;
      ausentes += d.ausentes;
      justificados += d.justificados;
      huerfanas += d.asist_huerfanas;
      atrasosPorteria += d.atrasos_porteria;
      retirosPorteria += d.retiros_porteria;
      anotacionesNegativas += d.anotaciones_negativas;
      califCount += d.calif_count;
      califSuma += d.calif_suma;
      evalInsuf += d.evaluaciones_insuficientes;
      libroRegistros += d.libro_registros;
      libroObjetivoLogrado += d.libro_objetivo_logrado;
    }

    gTotal += total;
    gPres += presentes;
    gAtr += atrasados;
    gAus += ausentes;
    gJust += justificados;
    gHuerf += huerfanas;
    gAtrPorteria += atrasosPorteria;
    gLibro += libroRegistros;

    const rendCurso = calcularRendimientoDiferenciado(estPorCurso.get(c.id) ?? []);
    const promCalif = califCount > 0 ? roundDec(califSuma / califCount, 2) : rendCurso.promedioCalificaciones;

    return {
      curso: c,
      asistencia: calcularAsistenciaDiferenciada({
        total,
        presentes,
        atrasados,
        ausentes,
        justificados,
        huerfanas,
      }),
      atrasosPorteria,
      retirosPorteria,
      anotacionesNegativas,
      califCount,
      promedioCalificaciones: promCalif,
      promedioPorEstudiante: rendCurso.promedioPorEstudiante,
      estudiantesConNotas: rendCurso.estudiantesConNotas,
      evaluacionesInsuficientes: evalInsuf,
      libroRegistros,
      libroObjetivoLogrado,
    };
  });

  return {
    porCurso,
    globalAsistencia: calcularAsistenciaDiferenciada({
      total: gTotal,
      presentes: gPres,
      atrasados: gAtr,
      ausentes: gAus,
      justificados: gJust,
      huerfanas: gHuerf,
    }),
    globalAtrasosPorteria: gAtrPorteria,
    globalRendimiento: calcularRendimientoDiferenciado(filasEstudiantes),
    totalLibro: gLibro,
  };
}

export interface ResumenAsignaturaRango {
  asignatura_id: string;
  nombre: string;
  color: string;
  califCount: number;
  promedioCalificaciones: number;
  evaluacionesInsuficientes: number;
}

export function agregarAsignaturasPorRango(
  filas: ReadonlyArray<IndicadorAsignaturaDiario>,
): ResumenAsignaturaRango[] {
  const mapa = new Map<
    string,
    { nombre: string; color: string; count: number; suma: number; insuf: number }
  >();
  for (const f of filas) {
    if (f.calif_count <= 0) continue;
    const prev = mapa.get(f.asignatura_id) ?? {
      nombre: f.asignatura_nombre,
      color: f.asignatura_color,
      count: 0,
      suma: 0,
      insuf: 0,
    };
    prev.count += f.calif_count;
    prev.suma += f.calif_suma;
    prev.insuf += f.evaluaciones_insuficientes;
    mapa.set(f.asignatura_id, prev);
  }
  return Array.from(mapa.entries())
    .map(([asignatura_id, a]) => ({
      asignatura_id,
      nombre: a.nombre,
      color: a.color,
      califCount: a.count,
      promedioCalificaciones: roundDec(a.suma / a.count, 2),
      evaluacionesInsuficientes: a.insuf,
    }))
    .sort((a, b) => b.promedioCalificaciones - a.promedioCalificaciones);
}

export interface TotalesPlataformaProduccion {
  colegiosProduccion: number;
  alumnosActivos: number;
  alumnosRetirados: number;
  docentesTotal: number;
  docentesConCuenta: number;
  cursosTotal: number;
  slotsTotal: number;
  slotsSinDocente: number;
  califTotal: number;
  evaluacionesInsuficientesTotal: number;
  asistHuerfanasTotal: number;
}

export function agregarPlataformaSuperadmin(
  filas: ReadonlyArray<IndicadorPlataformaSuperadmin>,
): TotalesPlataformaProduccion {
  const soloProd = filas.filter((f) => f.colegio_tipo === "produccion");
  return soloProd.reduce<TotalesPlataformaProduccion>(
    (acc, f) => ({
      colegiosProduccion: acc.colegiosProduccion + 1,
      alumnosActivos: acc.alumnosActivos + f.alumnos_activos,
      alumnosRetirados: acc.alumnosRetirados + f.alumnos_retirados,
      docentesTotal: acc.docentesTotal + f.docentes_total,
      docentesConCuenta: acc.docentesConCuenta + f.docentes_con_cuenta,
      cursosTotal: acc.cursosTotal + f.cursos_total,
      slotsTotal: acc.slotsTotal + f.slots_total,
      slotsSinDocente: acc.slotsSinDocente + f.slots_sin_docente,
      califTotal: acc.califTotal + f.calif_total,
      evaluacionesInsuficientesTotal:
        acc.evaluacionesInsuficientesTotal + f.evaluaciones_insuficientes_total,
      asistHuerfanasTotal: acc.asistHuerfanasTotal + f.asist_huerfanas_total,
    }),
    {
      colegiosProduccion: 0,
      alumnosActivos: 0,
      alumnosRetirados: 0,
      docentesTotal: 0,
      docentesConCuenta: 0,
      cursosTotal: 0,
      slotsTotal: 0,
      slotsSinDocente: 0,
      califTotal: 0,
      evaluacionesInsuficientesTotal: 0,
      asistHuerfanasTotal: 0,
    },
  );
}
