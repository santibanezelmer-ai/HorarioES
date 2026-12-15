// Cálculo y modelo de «Actas Anuales» (1° a 8° Básico).
// Reutiliza las reglas académicas oficiales de HorarioES (informes-notas y asistencia-calculo):
//   · No inventa notas ni reemplaza datos faltantes por cero.
//   · Las asignaturas conceptuales (Orientación, Religión) no se convierten en números ni entran
//     en los promedios.
//   · La asistencia considera exclusivamente los días lectivos en que el estudiante estuvo
//     efectivamente matriculado (fecha_ingreso..retirado_en). Cuando el registro de asistencia es
//     incompleto (baja cobertura de registros respecto a sus días lectivos), no se reporta un
//     porcentaje distorsionado ni se contamina el promedio del curso.
//   · La situación final se determina conforme al Decreto 67 (Art. 10 y Art. 11): solo se marca
//     «Promovido» cuando se cumplen objetivamente todos los requisitos con antecedentes completos.
//     Nunca se clasifica automáticamente como «Reprobado»: todo caso que requiera análisis de
//     antecedentes o tenga información incompleta queda como «Pendiente de revisión».
import {
  calcularAsistenciaAlumno,
  type RegistroAsistencia,
} from "@/lib/asistencia-calculo";
import type { AnioEscolar, ConfigInformes } from "@/lib/informes-config";
import type { AlumnoInforme } from "@/lib/informes-datos";
import {
  calcularNotas,
  esConceptual,
  esExcluidaDeInformes,
  nivelOficial,
  rangoDelPeriodo,
  redondear1,
  semestreDeFecha,
  type AsignaturaInforme,
  type NotaRegistrada,
} from "@/lib/informes-notas";
import { cursosPermitidos, type CursoPermiso } from "@/lib/informes-permisos";
import type { AppRole } from "@/lib/roles";

export type SituacionFinal = "Promovido" | "Pendiente de revisión" | "Retirado";

/** Cobertura mínima de días con registro propio sobre los días lectivos matriculados (80%). */
export const COBERTURA_ASISTENCIA_MIN_PCT = 80;

export interface CeldaAsignaturaActa {
  asignaturaId: string;
  conceptual: boolean;
  s1: number | null;
  s2: number | null;
  anual: number | null;
}

export interface FilaEstudianteActa {
  alumnoId: string;
  numeroLista: number | null;
  rut: string | null;
  nombres: string;
  apellidos: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombreCompleto: string;
  fechaIngreso: string | null;
  retiradoEn: string | null;
  asignaturas: CeldaAsignaturaActa[];
  promedioS1: number | null;
  promedioS2: number | null;
  promedioAnual: number | null;
  /** Porcentaje de asistencia solo cuando existe cobertura suficiente; null si faltan datos. */
  asistenciaPct: number | null;
  asistenciaCompleta: boolean;
  asistencias: number;
  registrosAsistencia: number;
  diasSinRegistro: number;
  diasLectivos: number;
  asignaturasEvaluadas: number;
  asignaturasReprobadas: number;
  situacionFinal: SituacionFinal;
  /** Explicación cuando la situación es «Pendiente de revisión» (Decreto 67 / datos incompletos). */
  motivoRevision: string | null;
}

export interface PromedioAsignaturaActa {
  asignaturaId: string;
  conceptual: boolean;
  s1: number | null;
  s2: number | null;
  anual: number | null;
  evaluados: number;
}

export interface EstadisticasActa {
  totalEstudiantes: number;
  evaluados: number;
  sinNotas: number;
  retirados: number;
  promovidos: number;
  promovidosPct: number | null;
  pendientesRevision: number;
  pendientesRevisionPct: number | null;
  promedioGeneralCurso: number | null;
  promedioS1Curso: number | null;
  promedioS2Curso: number | null;
  mayorPromedio: number | null;
  menorPromedio: number | null;
  asistenciaPromedioCurso: number | null;
  conAsistenciaCompleta: number;
  conAsistenciaIncompleta: number;
  promediosPorAsignatura: Record<string, PromedioAsignaturaActa>;
  tramos: {
    destacado: number; // 6.0 - 7.0
    bueno: number; // 5.0 - 5.9
    suficiente: number; // 4.0 - 4.9
    insuficiente: number; // < 4.0
  };
  totalCalificaciones: number;
  totalCalificacionesS1: number;
  totalCalificacionesS2: number;
}

export interface ActaAnualCurso {
  cursoId: string;
  cursoNombre: string;
  nivelOficial: string;
  anio: number;
  encabezado: {
    nombreOficial: string;
    provincia: string;
    comuna: string;
    rbd: string;
    decreto: string;
  };
  profesorJefe: string | null;
  fechaCorte: string;
  fechaEmision: string;
  asistenciaMinPct: number;
  asignaturas: AsignaturaInforme[];
  estudiantes: FilaEstudianteActa[];
  estadisticas: EstadisticasActa;
  avisos: string[];
}

export interface EntradaActaAnual {
  anioNumero: number;
  anio: AnioEscolar;
  corte: string;
  emision: string;
  asistenciaMinPct?: number;
  config: ConfigInformes;
  nombreColegio: string;
  cursoId: string;
  cursoNombre: string;
  profesorJefe: string | null;
  asignaturas: readonly AsignaturaInforme[];
  alumnos: readonly AlumnoInforme[];
  notasPorAlumno: ReadonlyMap<string, readonly NotaRegistrada[]>;
  asistenciaPorAlumno: ReadonlyMap<string, readonly RegistroAsistencia[]>;
  diasCurso: ReadonlySet<string>;
}

const CURSO_BASICO_RE = /^\s*([1-8])\s*°?\s*(?:a[nñ]o\s*)?(?:de\s*ense[nñ]anza\s*)?b[aá]sic/i;

/** Devuelve el número de grado (1..8) si el curso corresponde a 1°–8° Básico, o null. */
export function numeroCursoBasico(nombre: string): number | null {
  const m = CURSO_BASICO_RE.exec(nombre.trim());
  return m ? Number(m[1]) : null;
}

/** Indica si el curso pertenece a Educación Básica (1° a 8° Básico). */
export function esCursoBasico(nombre: string): boolean {
  return numeroCursoBasico(nombre) !== null;
}

/** Cursos de 1° a 8° Básico permitidos para el usuario actual, ordenados de 1° a 8°. */
export function cursosBasicosPermitidos<T extends CursoPermiso & { nombre: string }>(
  roles: readonly AppRole[],
  miDocenteId: string | null | undefined,
  cursos: readonly T[],
): T[] {
  return cursosPermitidos(roles, miDocenteId, cursos)
    .filter((c) => esCursoBasico(c.nombre))
    .sort((a, b) => {
      const na = numeroCursoBasico(a.nombre) ?? 99;
      const nb = numeroCursoBasico(b.nombre) ?? 99;
      return na - nb || a.nombre.localeCompare(b.nombre, "es-CL");
    });
}

/** Valida permisos RBAC antes de generar actas para uno o varios cursos. */
export function validarCursosActa<T extends CursoPermiso & { nombre: string }>(
  roles: readonly AppRole[],
  miDocenteId: string | null | undefined,
  cursosDisponibles: readonly T[],
  idsPedidos: readonly string[],
): { ok: true; cursos: T[] } | { ok: false; motivo: string } {
  if (!idsPedidos.length) {
    return { ok: false, motivo: "Selecciona al menos un curso para generar el acta." };
  }
  const permitidos = cursosBasicosPermitidos(roles, miDocenteId, cursosDisponibles);
  const porId = new Map(permitidos.map((c) => [c.id, c]));
  const elegidos: T[] = [];
  for (const id of idsPedidos) {
    const c = porId.get(id);
    if (!c) {
      return {
        ok: false,
        motivo: "No tienes permiso para generar actas de uno o más cursos seleccionados.",
      };
    }
    elegidos.push(c);
  }
  return { ok: true, cursos: elegidos };
}

const PREPOSICIONES_APELLIDO = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "san",
  "santa",
  "van",
  "von",
]);

/**
 * Separa «apellidos» en apellido paterno y materno preservando partículas compuestas
 * (p. ej. «Raimil del Río» → paterno «Raimil», materno «del Río»).
 */
export function dividirApellidos(apellidos: string): { paterno: string; materno: string } {
  const tokens = apellidos.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { paterno: "", materno: "" };
  if (tokens.length === 1) return { paterno: tokens[0], materno: "" };
  let finPaterno = 0;
  while (
    finPaterno < tokens.length - 1 &&
    PREPOSICIONES_APELLIDO.has(tokens[finPaterno].toLowerCase())
  ) {
    finPaterno++;
  }
  if (finPaterno >= tokens.length - 1) {
    return { paterno: tokens.slice(0, -1).join(" "), materno: tokens[tokens.length - 1] };
  }
  return {
    paterno: tokens.slice(0, finPaterno + 1).join(" "),
    materno: tokens.slice(finPaterno + 1).join(" "),
  };
}

/**
 * Evalúa la asistencia anual del estudiante considerando solo sus días lectivos efectivamente
 * matriculados y comprobando si la cobertura de registros es suficiente.
 */
export function evaluarAsistenciaActa(
  diasCurso: ReadonlySet<string>,
  registrosAlumno: readonly RegistroAsistencia[],
  rango: { desde: string; hasta: string },
  fechaIngreso: string | null,
  retiradoEn: string | null,
): {
  diasLectivos: number;
  registrosAsistencia: number;
  diasSinRegistro: number;
  asistencias: number;
  asistenciaCompleta: boolean;
  asistenciaPct: number | null;
} {
  const r = calcularAsistenciaAlumno(diasCurso, registrosAlumno, rango, fechaIngreso, retiradoEn);
  const registrosAsistencia = r.diasLectivos - r.sinRegistro;
  if (r.diasLectivos === 0 || registrosAsistencia === 0) {
    return {
      diasLectivos: r.diasLectivos,
      registrosAsistencia: 0,
      diasSinRegistro: r.sinRegistro,
      asistencias: r.asistencias,
      asistenciaCompleta: false,
      asistenciaPct: null,
    };
  }
  const cobertura = (registrosAsistencia / r.diasLectivos) * 100;
  const completa = cobertura >= COBERTURA_ASISTENCIA_MIN_PCT;
  return {
    diasLectivos: r.diasLectivos,
    registrosAsistencia,
    diasSinRegistro: r.sinRegistro,
    asistencias: r.asistencias,
    asistenciaCompleta: completa,
    asistenciaPct: completa ? r.porcentaje : null,
  };
}

/**
 * Determina la situación final conforme al Decreto 67 (Art. 10 y Art. 11) SIN reprobación
 * automática:
 *   · Retirado antes o hasta el corte → «Retirado».
 *   · Cumple objetivamente todos los requisitos con antecedentes completos (rendimiento Art. 10,
 *     asistencia completa ≥ mínimo institucional y ambos semestres cuando el curso los registra)
 *     → «Promovido».
 *   · Cualquier otro caso (logro insuficiente que exige análisis Art. 11, asistencia < mínimo,
 *     información incompleta de notas/asistencia o ingreso parcial) → «Pendiente de revisión» con
 *     motivo explícito. Nunca clasifica automáticamente como «Reprobado».
 */
export function calcularSituacionFinal(params: {
  retiradoEn: string | null;
  corte: string;
  asignaturasEvaluadas: number;
  asignaturasReprobadas: number;
  promedioAnual: number | null;
  asistenciaPct: number | null;
  asistenciaCompleta: boolean;
  registrosAsistencia: number;
  diasLectivos: number;
  asistenciaMinPct: number;
  faltaSemestreConCursoActivo?: boolean;
}): { situacionFinal: SituacionFinal; motivoRevision: string | null } {
  const {
    retiradoEn,
    corte,
    asignaturasEvaluadas,
    asignaturasReprobadas,
    promedioAnual,
    asistenciaPct,
    asistenciaCompleta,
    registrosAsistencia,
    diasLectivos,
    asistenciaMinPct,
    faltaSemestreConCursoActivo = false,
  } = params;

  if (retiradoEn && retiradoEn.slice(0, 10) <= corte) {
    return { situacionFinal: "Retirado", motivoRevision: null };
  }

  const motivos: string[] = [];

  if (asignaturasEvaluadas === 0 || promedioAnual === null) {
    motivos.push("Sin calificaciones registradas");
  } else {
    const promRed = redondear1(promedioAnual);
    const cumpleAcademico =
      asignaturasReprobadas === 0 ||
      (asignaturasReprobadas === 1 && promRed >= 4.5) ||
      (asignaturasReprobadas === 2 && promRed >= 5.0);
    if (!cumpleAcademico) {
      motivos.push(
        `Requiere análisis pedagógico Decreto 67 (${asignaturasReprobadas} asignatura(s) < 4,0)`,
      );
    }
    if (faltaSemestreConCursoActivo) {
      motivos.push("Antecedentes parciales (un semestre sin calificaciones)");
    }
  }

  if (!asistenciaCompleta) {
    motivos.push(
      diasLectivos === 0 || registrosAsistencia === 0
        ? "Sin registros suficientes de asistencia"
        : `Registro de asistencia incompleto (${registrosAsistencia}/${diasLectivos} días matriculados)`,
    );
  } else if (asistenciaPct !== null) {
    const pctEntero = Math.floor(Number(asistenciaPct.toPrecision(12)) + 0.5);
    if (pctEntero < asistenciaMinPct) {
      motivos.push(`Asistencia inferior al ${asistenciaMinPct}% (Decreto 67, Art. 11)`);
    }
  }

  if (motivos.length > 0) {
    return {
      situacionFinal: "Pendiente de revisión",
      motivoRevision: motivos.join(" · "),
    };
  }

  return { situacionFinal: "Promovido", motivoRevision: null };
}

function media(valores: readonly number[]): number | null {
  return valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null;
}

const mayus = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleUpperCase("es-CL");

/** Construye el acta anual completa de un curso con los datos reales del año escolar. */
export function construirActaAnual(e: EntradaActaAnual): ActaAnualCurso {
  const asistenciaMinPct = e.asistenciaMinPct ?? 85;
  const rango = rangoDelPeriodo("anual", e.anio, e.corte);
  const asignaturas = e.asignaturas.filter((a) => !esExcluidaDeInformes(a.nombre));

  let totalCalif = 0;
  let totalCalifS1 = 0;
  let totalCalifS2 = 0;
  let notasFueraTotal = 0;

  // Paso 1: calcular notas y asistencia por estudiante
  const precalculo = e.alumnos.map((al) => {
    const notasAl = e.notasPorAlumno.get(al.id) ?? [];
    for (const n of notasAl) {
      if (n.fecha > e.corte) continue;
      const sem = semestreDeFecha(n.fecha, e.anio);
      if (sem === "s1") {
        totalCalifS1++;
        totalCalif++;
      } else if (sem === "s2") {
        totalCalifS2++;
        totalCalif++;
      }
    }

    const resNotas = calcularNotas("anual", asignaturas, notasAl, e.anio, e.corte);
    notasFueraTotal += resNotas.notasFueraDeSemestre;

    const asistAl = e.asistenciaPorAlumno.get(al.id) ?? [];
    const resAsist = evaluarAsistenciaActa(
      e.diasCurso,
      asistAl,
      rango,
      al.fecha_ingreso,
      al.retirado_en,
    );

    return { al, resNotas, resAsist };
  });

  const cursoTieneS1 = totalCalifS1 > 0;
  const cursoTieneS2 = totalCalifS2 > 0;

  // Paso 2: determinar situación final con contexto del curso (sin reprobación automática)
  const estudiantes: FilaEstudianteActa[] = precalculo.map(({ al, resNotas, resAsist }) => {
    const celdas: CeldaAsignaturaActa[] = resNotas.filas.map((f) => ({
      asignaturaId: f.asignatura.id,
      conceptual: f.conceptual,
      s1: f.s1,
      s2: f.s2,
      anual: f.anual,
    }));

    const evaluadas = celdas.filter((c) => !c.conceptual && c.anual !== null);
    const reprobadas = evaluadas.filter((c) => redondear1(c.anual!) < 4.0).length;
    const faltaSemestre =
      (cursoTieneS1 && resNotas.promedioSemestre1 === null) ||
      (cursoTieneS2 && resNotas.promedioSemestre2 === null);
    const { paterno, materno } = dividirApellidos(al.apellidos);
    const { situacionFinal, motivoRevision } = calcularSituacionFinal({
      retiradoEn: al.retirado_en,
      corte: e.corte,
      asignaturasEvaluadas: evaluadas.length,
      asignaturasReprobadas: reprobadas,
      promedioAnual: resNotas.promedioGeneral,
      asistenciaPct: resAsist.asistenciaPct,
      asistenciaCompleta: resAsist.asistenciaCompleta,
      registrosAsistencia: resAsist.registrosAsistencia,
      diasLectivos: resAsist.diasLectivos,
      asistenciaMinPct,
      faltaSemestreConCursoActivo: faltaSemestre,
    });

    return {
      alumnoId: al.id,
      numeroLista: al.numero_lista,
      rut: al.rut,
      nombres: al.nombres.trim(),
      apellidos: al.apellidos.trim(),
      apellidoPaterno: paterno,
      apellidoMaterno: materno,
      nombreCompleto: [al.apellidos.trim(), al.nombres.trim()].filter(Boolean).join(", "),
      fechaIngreso: al.fecha_ingreso,
      retiradoEn: al.retirado_en,
      asignaturas: celdas,
      promedioS1: resNotas.promedioSemestre1,
      promedioS2: resNotas.promedioSemestre2,
      promedioAnual: resNotas.promedioGeneral,
      asistenciaPct: resAsist.asistenciaPct,
      asistenciaCompleta: resAsist.asistenciaCompleta,
      asistencias: resAsist.asistencias,
      registrosAsistencia: resAsist.registrosAsistencia,
      diasSinRegistro: resAsist.diasSinRegistro,
      diasLectivos: resAsist.diasLectivos,
      asignaturasEvaluadas: evaluadas.length,
      asignaturasReprobadas: reprobadas,
      situacionFinal,
      motivoRevision,
    };
  });

  const promediosPorAsignatura: Record<string, PromedioAsignaturaActa> = {};
  for (const a of asignaturas) {
    const conceptual = esConceptual(a.nombre);
    if (conceptual) {
      promediosPorAsignatura[a.id] = {
        asignaturaId: a.id,
        conceptual: true,
        s1: null,
        s2: null,
        anual: null,
        evaluados: 0,
      };
      continue;
    }
    const valsS1: number[] = [];
    const valsS2: number[] = [];
    const valsAn: number[] = [];
    for (const st of estudiantes) {
      const c = st.asignaturas.find((x) => x.asignaturaId === a.id);
      if (!c) continue;
      if (c.s1 !== null) valsS1.push(c.s1);
      if (c.s2 !== null) valsS2.push(c.s2);
      if (c.anual !== null) valsAn.push(c.anual);
    }
    promediosPorAsignatura[a.id] = {
      asignaturaId: a.id,
      conceptual: false,
      s1: media(valsS1),
      s2: media(valsS2),
      anual: media(valsAn),
      evaluados: valsAn.length,
    };
  }

  const conPromedio = estudiantes.filter((s) => s.promedioAnual !== null);
  const promsAnuales = conPromedio.map((s) => s.promedioAnual!);
  const promsS1 = estudiantes.map((s) => s.promedioS1).filter((v): v is number => v !== null);
  const promsS2 = estudiantes.map((s) => s.promedioS2).filter((v): v is number => v !== null);
  const asistenciasCompletas = estudiantes
    .filter((s) => s.asistenciaCompleta && s.asistenciaPct !== null)
    .map((s) => s.asistenciaPct!);

  const retirados = estudiantes.filter((s) => s.situacionFinal === "Retirado").length;
  const sinNotas = estudiantes.filter(
    (s) => s.situacionFinal !== "Retirado" && s.promedioAnual === null,
  ).length;
  const promovidos = estudiantes.filter((s) => s.situacionFinal === "Promovido").length;
  const pendientesRevision = estudiantes.filter(
    (s) => s.situacionFinal === "Pendiente de revisión",
  ).length;
  const baseSituacion = promovidos + pendientesRevision;
  const conAsistenciaIncompleta = estudiantes.filter(
    (s) => s.situacionFinal !== "Retirado" && !s.asistenciaCompleta,
  ).length;

  const tramos = { destacado: 0, bueno: 0, suficiente: 0, insuficiente: 0 };
  for (const p of promsAnuales) {
    const r = redondear1(p);
    if (r >= 6.0) tramos.destacado++;
    else if (r >= 5.0) tramos.bueno++;
    else if (r >= 4.0) tramos.suficiente++;
    else tramos.insuficiente++;
  }

  const avisos: string[] = [];
  if (estudiantes.length === 0) {
    avisos.push("El curso no registra estudiantes vigentes en el año escolar.");
  }
  if (conPromedio.length === 0 && estudiantes.length > 0) {
    avisos.push("Aún no existen calificaciones registradas para este curso hasta la fecha de corte.");
  } else if (sinNotas > 0) {
    avisos.push(
      `${sinNotas} estudiante(s) sin calificaciones registradas quedan «Pendiente de revisión».`,
    );
  }
  if (asistenciasCompletas.length === 0 && estudiantes.length > 0) {
    avisos.push("Sin registros de asistencia suficientes en el período (columna asistencia en blanco).");
  } else if (conAsistenciaIncompleta > 0) {
    avisos.push(
      `${conAsistenciaIncompleta} estudiante(s) presentan registro de asistencia incompleto respecto a sus días matriculados; no se incluye un porcentaje parcial en el promedio del curso y quedan «Pendiente de revisión».`,
    );
  }
  if (notasFueraTotal > 0) {
    avisos.push(
      `${notasFueraTotal} calificación(es) con fecha fuera de los semestres no fueron consideradas.`,
    );
  }
  if (pendientesRevision > 0) {
    avisos.push(
      `${pendientesRevision} estudiante(s) quedan «Pendiente de revisión» conforme al Decreto 67 (requieren análisis de antecedentes; no se aplica reprobación automática).`,
    );
  }

  const nombreOficial = e.config.nombre_oficial || e.nombreColegio;

  return {
    cursoId: e.cursoId,
    cursoNombre: e.cursoNombre,
    nivelOficial: nivelOficial(e.cursoNombre),
    anio: e.anioNumero,
    encabezado: {
      nombreOficial: mayus(nombreOficial),
      provincia: mayus(e.config.provincia),
      comuna: mayus(e.config.comuna),
      rbd: e.config.rbd.trim(),
      decreto: mayus(e.config.decreto),
    },
    profesorJefe: e.profesorJefe,
    fechaCorte: e.corte,
    fechaEmision: e.emision,
    asistenciaMinPct,
    asignaturas,
    estudiantes,
    estadisticas: {
      totalEstudiantes: estudiantes.length,
      evaluados: conPromedio.length,
      sinNotas,
      retirados,
      promovidos,
      promovidosPct: baseSituacion ? (promovidos / baseSituacion) * 100 : null,
      pendientesRevision,
      pendientesRevisionPct: baseSituacion ? (pendientesRevision / baseSituacion) * 100 : null,
      promedioGeneralCurso: media(promsAnuales),
      promedioS1Curso: media(promsS1),
      promedioS2Curso: media(promsS2),
      mayorPromedio: promsAnuales.length ? Math.max(...promsAnuales) : null,
      menorPromedio: promsAnuales.length ? Math.min(...promsAnuales) : null,
      asistenciaPromedioCurso: media(asistenciasCompletas),
      conAsistenciaCompleta: asistenciasCompletas.length,
      conAsistenciaIncompleta,
      promediosPorAsignatura,
      tramos,
      totalCalificaciones: totalCalif,
      totalCalificacionesS1: totalCalifS1,
      totalCalificacionesS2: totalCalifS2,
    },
    avisos,
  };
}

/** Abreviatura clara para cabeceras compactas en el PDF horizontal. */
export function etiquetaCortaAsignatura(nombre: string): string {
  const n = nombre.trim();
  const l = n.toLowerCase();
  if (/^lenguaje/.test(l)) return "LENG.";
  if (/^matem[aá]t/.test(l)) return "MAT.";
  if (/^ciencias/.test(l)) return "C. NAT.";
  if (/^historia/.test(l)) return "HIST.";
  if (/^ed\.?\s*f[ií]sica/.test(l)) return "ED. FÍS.";
  if (/^ingl[eé]s/.test(l)) return "INGLÉS";
  if (/^m[uú]sica/.test(l)) return "MÚSICA";
  if (/^orientaci[oó]n/.test(l)) return "ORIENT.";
  if (/^tecnolog[ií]a/.test(l)) return "TECNOL.";
  if (/^artes/.test(l)) return "ARTES";
  if (/^religi[oó]n/.test(l)) return "RELIG.";
  if (/^lcm$/i.test(n)) return "LCM";
  return n.length > 10 ? `${n.slice(0, 9).toUpperCase()}.` : n.toUpperCase();
}
