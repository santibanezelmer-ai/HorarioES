// Carga de datos para los informes de notas. Todas las consultas usan la sesión del usuario
// (supabase del navegador), así que las políticas RLS deciden qué filas llegan: un docente solo
// obtiene lo que RLS le permite (p. ej. todas las asignaturas de su curso si es profesor jefe).
// Solo lectura. Las consultas grandes se leen por páginas para no truncarse en el límite de filas
// de la API (1.000 por defecto).
import { supabase } from "@/integrations/supabase/client";
import { diasConAsistenciaDelCurso, type RegistroAsistencia } from "@/lib/asistencia-calculo";
import {
  esConceptual,
  esExcluidaDeInformes,
  type AsignaturaInforme,
  type NotaRegistrada,
} from "@/lib/informes-notas";
import {
  esMatriculaExclusivamenteFutura,
  resolverNominaHistorica,
} from "@/lib/matricula-promocion";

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

type ClienteInformes = Pick<typeof supabase, "from">;

/** Cursos del colegio con su profesor jefe (RLS decide cuáles llegan). */
export async function cargarCursos(
  colegioId: string,
  cliente: ClienteInformes = supabase,
): Promise<CursoInforme[]> {
  const { data, error } = await cliente
    .from("cursos")
    .select("id, nombre, prof_jefe_id, asignaturas")
    .eq("colegio_id", colegioId)
    .order("nombre");
  if (error) throw new Error(error.message);
  return (data ?? []) as CursoInforme[];
}

/** Estudiantes del curso vigentes en algún momento desde `desde` (incluye retiros posteriores). */
export async function cargarAlumnos(
  colegioId: string,
  cursoId: string,
  desde: string,
  hasta?: string,
  cliente: ClienteInformes = supabase,
): Promise<AlumnoInforme[]> {
  let query = cliente
    .from("alumnos")
    .select("id, curso_id, nombres, apellidos, rut, numero_lista, fecha_ingreso, retirado_en")
    .eq("colegio_id", colegioId)
    .eq("curso_id", cursoId)
    .or(`retirado_en.is.null,retirado_en.gte.${desde}`);
  if (hasta) {
    query = query.or(`fecha_ingreso.is.null,fecha_ingreso.lte.${hasta}`);
  }
  const { data, error } = await query
    .order("numero_lista", { nullsFirst: false })
    .order("apellidos");
  if (error) throw new Error(error.message);
  return (data ?? []) as AlumnoInforme[];
}

/**
 * Nómina histórica exacta de un curso para un año escolar (`desde..hasta`).
 * Protege actas e informes históricos contra cambios posteriores de matrícula (p. ej. matrícula
 * 2027): conserva estudiantes con calificaciones/asistencia en el curso ese año aunque luego hayan
 * sido promovidos, y excluye estudiantes ingresados o matriculados solo para un año futuro.
 */
export async function cargarAlumnosHistoricos(
  colegioId: string,
  cursoId: string,
  desde: string,
  hasta: string,
  anioEscolar: number,
  cliente: ClienteInformes = supabase,
): Promise<AlumnoInforme[]> {
  const [actuales, notasIds, asistIds] = await Promise.all([
    cargarAlumnos(colegioId, cursoId, desde, hasta, cliente),
    leerTodo<{ alumno_id: string }>((a, b) =>
      cliente
        .from("calificaciones")
        .select("alumno_id")
        .eq("colegio_id", colegioId)
        .eq("curso_id", cursoId)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    leerTodo<{ alumno_id: string }>((a, b) =>
      cliente
        .from("asistencias")
        .select("alumno_id")
        .eq("colegio_id", colegioId)
        .eq("curso_id", cursoId)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
  ]);

  const actividadEnCursoIds = new Set<string>([
    ...notasIds.map((r) => r.alumno_id),
    ...asistIds.map((r) => r.alumno_id),
  ]);
  const actualesPorId = new Map(actuales.map((a) => [a.id, a]));

  // Estudiantes que tienen calificaciones o asistencia en este curso ese año pero ya no están en
  // `alumnos.curso_id` (p. ej. promovidos en un año posterior): se recuperan para su acta histórica.
  const faltantesIds = [...actividadEnCursoIds].filter((id) => !actualesPorId.has(id));
  let historicosExtra: AlumnoInforme[] = [];
  if (faltantesIds.length > 0) {
    const { data, error } = await cliente
      .from("alumnos")
      .select("id, curso_id, nombres, apellidos, rut, numero_lista, fecha_ingreso, retirado_en")
      .eq("colegio_id", colegioId)
      .in("id", faltantesIds);
    if (!error && data) {
      historicosExtra = data as AlumnoInforme[];
    }
  }
  const alumnosConActividadEnCurso: AlumnoInforme[] = [
    ...actuales.filter((a) => actividadEnCursoIds.has(a.id)),
    ...historicosExtra,
  ];

  // Estudiantes actualmente en el curso pero sin actividad en [desde, hasta]: se comprueba si
  // corresponden realmente a otro curso ese año o a una matrícula futura (> anioEscolar).
  const sinActividadIds = actuales
    .filter((a) => !actividadEnCursoIds.has(a.id))
    .map((a) => a.id);

  const enOtroCurso = new Set<string>();
  const soloFuturo = new Set<string>();
  if (sinActividadIds.length > 0) {
    type FilaMatriculaFutura = {
      alumno_id: string | null;
      fecha_aprobacion: string | null;
      periodos_matricula: { anio: number; nombre: string } | null;
    };

    const [otrasNotas, otrasAsist, matsFuturas] = await Promise.all([
      leerTodo<{ alumno_id: string }>((a, b) =>
        cliente
          .from("calificaciones")
          .select("alumno_id")
          .eq("colegio_id", colegioId)
          .in("alumno_id", sinActividadIds)
          .neq("curso_id", cursoId)
          .gte("fecha", desde)
          .lte("fecha", hasta)
          .order("id")
          .range(a, b),
      ),
      leerTodo<{ alumno_id: string }>((a, b) =>
        cliente
          .from("asistencias")
          .select("alumno_id")
          .eq("colegio_id", colegioId)
          .in("alumno_id", sinActividadIds)
          .neq("curso_id", cursoId)
          .gte("fecha", desde)
          .lte("fecha", hasta)
          .order("id")
          .range(a, b),
      ),
      leerTodo<FilaMatriculaFutura>((a, b) =>
        cliente
          .from("matriculas")
          .select("alumno_id, estado, fecha_aprobacion, periodos_matricula(anio, nombre)")
          .eq("colegio_id", colegioId)
          .in("alumno_id", sinActividadIds)
          .eq("estado", "aprobada")
          .order("id")
          .range(a, b) as unknown as PromiseLike<Respuesta<FilaMatriculaFutura>>,
      ).catch(() => [] as FilaMatriculaFutura[]),
    ]);
    for (const r of otrasNotas) {
      enOtroCurso.add(r.alumno_id);
    }
    for (const r of otrasAsist) {
      enOtroCurso.add(r.alumno_id);
    }
    if (matsFuturas.length > 0) {
      const porAl = new Map<string, { tieneActual: boolean; tieneFutura: boolean }>();
      for (const m of matsFuturas) {
        if (!m.alumno_id) continue;
        const p = m.periodos_matricula;
        const esFutura = esMatriculaExclusivamenteFutura({
          anioConsultado: anioEscolar,
          periodoAnio: p?.anio ?? null,
          periodoNombre: p?.nombre ?? null,
          fechaAprobacion: m.fecha_aprobacion,
        });
        const st = porAl.get(m.alumno_id) ?? { tieneActual: false, tieneFutura: false };
        if (esFutura) st.tieneFutura = true;
        else if (p?.anio !== undefined && p.anio <= anioEscolar) st.tieneActual = true;
        porAl.set(m.alumno_id, st);
      }
      for (const [alId, st] of porAl) {
        if (st.tieneFutura && !st.tieneActual) soloFuturo.add(alId);
      }
    }
  }

  return resolverNominaHistorica({
    cursoId,
    desde,
    hasta,
    alumnosActualesDelCurso: actuales,
    alumnosConActividadEnCurso,
    alumnosConActividadEnOtroCurso: enOtroCurso,
    alumnosSoloMatriculaFutura: soloFuturo,
  });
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
  cliente: ClienteInformes = supabase,
): Promise<DatosCursoInforme> {
  const [asigs, notas, asistencias, jefe] = await Promise.all([
    cliente
      .from("asignaturas")
      .select("id, nombre, orden")
      .eq("colegio_id", colegioId)
      .order("orden"),
    leerTodo<NotaRegistrada & { alumno_id: string; id: string }>((a, b) =>
      cliente
        .from("calificaciones")
        .select("id, alumno_id, asignatura_id, nota, ponderacion, fecha, descripcion, created_at")
        .eq("colegio_id", colegioId)
        .eq("curso_id", curso.id)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    leerTodo<RegistroAsistencia & { id: string }>((a, b) =>
      cliente
        .from("asistencias")
        .select("id, alumno_id, fecha, estado")
        .eq("colegio_id", colegioId)
        .eq("curso_id", curso.id)
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    curso.prof_jefe_id
      ? cliente
          .from("docentes")
          .select("nombre")
          .eq("colegio_id", colegioId)
          .eq("id", curso.prof_jefe_id)
          .maybeSingle()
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
    (a) =>
      !esExcluidaDeInformes(a.nombre) &&
      (asignadas.has(a.id) || conNotas.has(a.id) || (sinConfig && esConceptual(a.nombre))),
  );
}
