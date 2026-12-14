// Carga de datos para los informes de notas. Todas las consultas usan la sesión del usuario
// (supabase del navegador), así que las políticas RLS deciden qué filas llegan: un docente solo
// obtiene lo que RLS le permite (p. ej. todas las asignaturas de su curso si es profesor jefe).
// Solo lectura. Las consultas grandes se leen por páginas para no truncarse en el límite de filas
// de la API (1.000 por defecto).
import { supabase } from "@/integrations/supabase/client";
import { diasConAsistenciaDelCurso, type RegistroAsistencia } from "@/lib/asistencia-calculo";
import { esConceptual, type AsignaturaInforme, type NotaRegistrada } from "@/lib/informes-notas";

const PAGINA = 1000;

interface Respuesta<T> {
  data: T[] | null;
  error: { message: string } | null;
}

/** Lee todas las filas de una consulta ordenada, página a página. */
export async function leerTodo<T>(
  consulta: (desde: number, hasta: number) => PromiseLike<Respuesta<T>>,
): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await consulta(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if (!data || data.length < PAGINA) return filas;
  }
}

export interface CursoInforme {
  id: string;
  nombre: string;
  prof_jefe_id: string | null;
  asignaturas: unknown;
}

export interface AlumnoInforme {
  id: string;
  curso_id: string;
  nombres: string;
  apellidos: string;
  rut: string | null;
  numero_lista: number | null;
  fecha_ingreso: string | null;
  retirado_en: string | null;
}

export interface DatosCursoInforme {
  curso: CursoInforme;
  profesorJefe: string | null;
  alumnos: AlumnoInforme[];
  asignaturas: AsignaturaInforme[];
  notasPorAlumno: Map<string, NotaRegistrada[]>;
  asistenciaPorAlumno: Map<string, RegistroAsistencia[]>;
  diasCurso: Set<string>;
}

/** Cursos del colegio con su profesor jefe (RLS decide cuáles llegan). */
export async function cargarCursos(colegioId: string): Promise<CursoInforme[]> {
  const { data, error } = await supabase
    .from("cursos")
    .select("id, nombre, prof_jefe_id, asignaturas")
    .eq("colegio_id", colegioId)
    .order("nombre");
  if (error) throw new Error(error.message);
  return (data ?? []) as CursoInforme[];
}

/** Estudiantes del curso vigentes en algún momento desde `desde` (incluye retiros posteriores). */
export async function cargarAlumnos(cursoId: string, desde: string): Promise<AlumnoInforme[]> {
  const { data, error } = await supabase
    .from("alumnos")
    .select("id, curso_id, nombres, apellidos, rut, numero_lista, fecha_ingreso, retirado_en")
    .eq("curso_id", cursoId)
    .or(`retirado_en.is.null,retirado_en.gte.${desde}`)
    .order("numero_lista", { nullsFirst: false })
    .order("apellidos");
  if (error) throw new Error(error.message);
  return (data ?? []) as AlumnoInforme[];
}

/**
 * Datos del curso para el rango [desde, hasta] (hasta = fecha de corte o fin del período).
 * @param alumnoIds estudiantes a incluir (ya validados contra el curso)
 */
export async function cargarDatosCurso(
  colegioId: string,
  curso: CursoInforme,
  alumnos: AlumnoInforme[],
  desde: string,
  hasta: string,
): Promise<DatosCursoInforme> {
  const [asigs, notas, asistencias, jefe] = await Promise.all([
    supabase
      .from("asignaturas")
      .select("id, nombre, orden")
      .eq("colegio_id", colegioId)
      .order("orden"),
    leerTodo<NotaRegistrada & { alumno_id: string; id: string }>((a, b) =>
      supabase
        .from("calificaciones")
        .select("id, alumno_id, asignatura_id, nota, ponderacion, fecha, descripcion, created_at")
        .eq("curso_id", curso.id)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    leerTodo<RegistroAsistencia & { id: string }>((a, b) =>
      supabase
        .from("asistencias")
        .select("id, alumno_id, fecha, estado")
        .eq("curso_id", curso.id)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    curso.prof_jefe_id
      ? supabase.from("docentes").select("nombre").eq("id", curso.prof_jefe_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (asigs.error) throw new Error(asigs.error.message);

  const incluidos = new Set(alumnos.map((a) => a.id));
  const notasPorAlumno = new Map<string, NotaRegistrada[]>();
  for (const n of notas) {
    if (!incluidos.has(n.alumno_id)) continue;
    const lista = notasPorAlumno.get(n.alumno_id) ?? [];
    lista.push(n);
    notasPorAlumno.set(n.alumno_id, lista);
  }
  const asistenciaPorAlumno = new Map<string, RegistroAsistencia[]>();
  for (const r of asistencias) {
    const lista = asistenciaPorAlumno.get(r.alumno_id) ?? [];
    lista.push(r);
    asistenciaPorAlumno.set(r.alumno_id, lista);
  }

  return {
    curso,
    profesorJefe: (jefe.data as { nombre: string } | null)?.nombre ?? null,
    alumnos,
    asignaturas: asignaturasDelCurso(
      curso,
      (asigs.data ?? []) as AsignaturaInforme[],
      new Set(notas.map((n) => n.asignatura_id)),
    ),
    notasPorAlumno,
    asistenciaPorAlumno,
    // Días lectivos: los del curso completo (todos sus estudiantes), no solo los seleccionados
    diasCurso: diasConAsistenciaDelCurso(asistencias),
  };
}

/**
 * Asignaturas de la ficha: las asignadas al curso (cursos.asignaturas, horas > 0) más las que
 * tengan notas en el curso, en el orden institucional. Si el curso no tiene asignaturas
 * configuradas, se usan las que tienen notas y las conceptuales del colegio.
 */
export function asignaturasDelCurso(
  curso: Pick<CursoInforme, "asignaturas">,
  todas: readonly AsignaturaInforme[],
  conNotas: ReadonlySet<string>,
): AsignaturaInforme[] {
  const horas =
    curso.asignaturas && typeof curso.asignaturas === "object"
      ? (curso.asignaturas as Record<string, unknown>)
      : {};
  const asignadas = new Set(
    Object.entries(horas)
      .filter(([, h]) => Number(h) > 0)
      .map(([id]) => id),
  );
  const sinConfig = asignadas.size === 0;
  return todas.filter(
    (a) => asignadas.has(a.id) || conNotas.has(a.id) || (sinConfig && esConceptual(a.nombre)),
  );
}
