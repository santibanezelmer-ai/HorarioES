// Reglas de matrícula del próximo año escolar (p. ej. matrícula 2027 durante cierre 2026)
// y protección de nóminas históricas para Actas Anuales e Informes de Notas.
//
// Reglas obligatorias:
//   · Progresión estándar: 1°→2°, 2°→3°, 3°→4°, 4°→5°, 5°→6°, 6°→7°, 7°→8° Básico
//     (más Pre-Kínder→Kínder→1° Básico).
//   · Promovido → pasa al curso siguiente.
//   · Repite → permanece en el mismo nivel.
//   · Estudiante nuevo → ingresa directamente al curso correspondiente.
//   · Retirado o trasladado → conserva su situación administrativa (sin promoción automática).
//   · Sin situación académica final definida → no promueve automáticamente por matricular.
//   · Las actas e informes históricos reconstruyen la nómina del año seleccionado y nunca mezclan
//     estudiantes matriculados exclusivamente para un año futuro.
import type { CursoDbBasico } from "@/lib/ficha-matricula-datos";
import { extraerFichaExtendida } from "@/lib/ficha-matricula-datos";
import type { AlumnoInforme } from "@/lib/informes-datos";
import { hoyChile } from "@/lib/informes-fichas";
import { ESTADO_MATRICULA } from "@/lib/matricula-revision";
import type { Matricula } from "@/lib/matricula.types";

export const SITUACIONES_ACADEMICAS_ORIGEN = [
  "",
  "promovido",
  "repite",
  "retirado",
  "trasladado",
  "pendiente",
] as const;
export type SituacionAcademicaOrigen = (typeof SITUACIONES_ACADEMICAS_ORIGEN)[number];

export type CondicionEstudianteMatricula = "nuevo" | "antiguo";

export const ETIQUETA_SITUACION_ORIGEN: Record<SituacionAcademicaOrigen, string> = {
  "": "Sin definir",
  promovido: "Promovido",
  repite: "Repite nivel",
  retirado: "Retirado",
  trasladado: "Trasladado",
  pendiente: "Pendiente de revisión",
};

/** Mapa oficial de progresión de cursos (curso actual → curso siguiente). */
export const MAPA_PROGRESION_CURSO: Readonly<Record<string, string>> = {
  "pre-kinder": "Kínder",
  kinder: "1° Básico",
  "1": "2° Básico",
  "2": "3° Básico",
  "3": "4° Básico",
  "4": "5° Básico",
  "5": "6° Básico",
  "6": "7° Básico",
  "7": "8° Básico",
};

function normalizar(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Clave canónica de nivel para progresión (pre-kinder, kinder, 1..8). */
export function claveNivelCurso(nombreCurso: string): string | null {
  const n = normalizar(nombreCurso);
  if (!n || n.includes("opcion 4") || n.includes("taller") || n.includes("medio")) return null;
  if (/\bpre[\s-]*kinder\b|\bnt1\b|\bpk\b/.test(n)) return "pre-kinder";
  if (/\bkinder\b|\bnt2\b/.test(n)) return "kinder";
  const m = /^\s*0?([1-8])\s*(?:°|º|o|ro|do|to|vo)?(?:\s|$|\b)/.exec(n);
  return m ? m[1] : null;
}

/** Nombre estándar del curso siguiente para progresión regular (p. ej. «6° Básico» → «7° Básico»). */
export function cursoSiguienteNombre(cursoOrigenNombre: string): string | null {
  const clave = claveNivelCurso(cursoOrigenNombre);
  if (!clave) return null;
  return MAPA_PROGRESION_CURSO[clave] ?? null;
}

/** Busca el curso real del establecimiento cuyo nivel coincide con `nombreObjetivo`. */
export function buscarCursoPorNivel<T extends CursoDbBasico>(
  nombreObjetivo: string,
  cursos: readonly T[],
): T | null {
  const claveObj = claveNivelCurso(nombreObjetivo);
  if (!claveObj) return null;
  return cursos.find((c) => claveNivelCurso(c.nombre) === claveObj) ?? null;
}

export interface ResultadoDestinoMatricula {
  cursoDestinoId: string | null;
  cursoDestinoNombre: string | null;
  /** True cuando el estudiante registra retiro o traslado y conserva su situación administrativa. */
  conservaSituacionAdministrativa: boolean;
  /** True cuando no existe situación académica final confirmada y no debe promoverse automáticamente. */
  bloqueaPromocionAutomatica: boolean;
  aviso: string | null;
}

/**
 * Resuelve el curso de destino sugerido para una matrícula según condición y situación académica
 * final del estudiante. Nunca promueve automáticamente por el simple hecho de matricular.
 */
export function resolverDestinoMatricula(params: {
  condicion: CondicionEstudianteMatricula;
  situacionAcademica: SituacionAcademicaOrigen;
  cursoProcedenciaNombre: string | null;
  cursoDestinoManualId?: string | null;
  cursosDisponibles: readonly CursoDbBasico[];
}): ResultadoDestinoMatricula {
  const {
    condicion,
    situacionAcademica,
    cursoProcedenciaNombre,
    cursoDestinoManualId,
    cursosDisponibles,
  } = params;

  if (condicion === "nuevo") {
    const manual = cursoDestinoManualId
      ? cursosDisponibles.find((c) => c.id === cursoDestinoManualId) ?? null
      : null;
    return {
      cursoDestinoId: manual?.id ?? null,
      cursoDestinoNombre: manual?.nombre ?? null,
      conservaSituacionAdministrativa: false,
      bloqueaPromocionAutomatica: false,
      aviso: null,
    };
  }

  // Estudiante antiguo (rematrícula)
  if (situacionAcademica === "retirado" || situacionAcademica === "trasladado") {
    const etiqueta = situacionAcademica === "retirado" ? "retirado" : "trasladado";
    return {
      cursoDestinoId: null,
      cursoDestinoNombre: null,
      conservaSituacionAdministrativa: true,
      bloqueaPromocionAutomatica: true,
      aviso: `Estudiante ${etiqueta}: conserva su situación administrativa y no se promueve automáticamente.`,
    };
  }

  if (situacionAcademica === "" || situacionAcademica === "pendiente") {
    return {
      cursoDestinoId: null,
      cursoDestinoNombre: null,
      conservaSituacionAdministrativa: false,
      bloqueaPromocionAutomatica: true,
      aviso:
        "No se promueve automáticamente al matricular: confirma primero si el estudiante fue Promovido o Repite.",
    };
  }

  if (!cursoProcedenciaNombre?.trim()) {
    return {
      cursoDestinoId: null,
      cursoDestinoNombre: null,
      conservaSituacionAdministrativa: false,
      bloqueaPromocionAutomatica: true,
      aviso: "Selecciona el curso de procedencia para determinar el curso de destino.",
    };
  }

  if (situacionAcademica === "repite") {
    const mismo = buscarCursoPorNivel(cursoProcedenciaNombre, cursosDisponibles);
    return {
      cursoDestinoId: mismo?.id ?? null,
      cursoDestinoNombre: mismo?.nombre ?? cursoProcedenciaNombre.trim(),
      conservaSituacionAdministrativa: false,
      bloqueaPromocionAutomatica: false,
      aviso: null,
    };
  }

  // Promovido → curso siguiente
  const siguienteNombre = cursoSiguienteNombre(cursoProcedenciaNombre);
  if (!siguienteNombre) {
    return {
      cursoDestinoId: null,
      cursoDestinoNombre: null,
      conservaSituacionAdministrativa: false,
      bloqueaPromocionAutomatica: false,
      aviso: `Egreso o curso sin siguiente nivel básico registrado (${cursoProcedenciaNombre.trim()}).`,
    };
  }
  const siguienteCurso = buscarCursoPorNivel(siguienteNombre, cursosDisponibles);
  return {
    cursoDestinoId: siguienteCurso?.id ?? null,
    cursoDestinoNombre: siguienteCurso?.nombre ?? siguienteNombre,
    conservaSituacionAdministrativa: false,
    bloqueaPromocionAutomatica: false,
    aviso: null,
  };
}

/**
 * Valida que el curso de destino elegido sea coherente con la situación académica declarada
 * (evita promover a un estudiante que repite o a uno retirado/trasladado sin decisión expresa).
 */
export function validarAsignacionDestino(params: {
  condicion: CondicionEstudianteMatricula;
  situacionAcademica: SituacionAcademicaOrigen;
  cursoProcedenciaNombre: string | null;
  cursoDestinoNombre: string | null;
}): string | null {
  const { condicion, situacionAcademica, cursoProcedenciaNombre, cursoDestinoNombre } = params;
  if (condicion === "nuevo") return null;

  if (situacionAcademica === "retirado" || situacionAcademica === "trasladado") {
    return `No corresponde oficializar promoción: el estudiante figura como ${situacionAcademica} y debe conservar su situación administrativa.`;
  }
  if (!cursoProcedenciaNombre || !cursoDestinoNombre) return null;

  const claveOrig = claveNivelCurso(cursoProcedenciaNombre);
  const claveDest = claveNivelCurso(cursoDestinoNombre);
  if (!claveOrig || !claveDest) return null;

  if (situacionAcademica === "repite" && claveDest !== claveOrig) {
    return `El estudiante repite nivel (${cursoProcedenciaNombre}): el curso de destino debe ser el mismo nivel, no ${cursoDestinoNombre}.`;
  }
  if (situacionAcademica === "promovido") {
    const esperado = cursoSiguienteNombre(cursoProcedenciaNombre);
    const claveEsp = esperado ? claveNivelCurso(esperado) : null;
    if (claveEsp && claveDest !== claveEsp) {
      return `Un estudiante promovido desde ${cursoProcedenciaNombre} corresponde a ${esperado}, no a ${cursoDestinoNombre}.`;
    }
  }
  if ((situacionAcademica === "" || situacionAcademica === "pendiente") && claveDest !== claveOrig) {
    return `No se puede promover automáticamente desde ${cursoProcedenciaNombre} a ${cursoDestinoNombre} sin confirmar la situación académica final (Promovido).`;
  }
  return null;
}

export interface IdentificacionMatriculaAnual {
  anioMatricula: number | null;
  anioPeriodoColumna: number | null;
  desfaseAnioPeriodo: { anioColumna: number; anioNombre: number } | null;
  /** Alerta bloqueante cuando el nombre del período menciona un año distinto a la columna formal `anio`. */
  alertaPeriodoInconsistente: string | null;
  esAnioFuturo: boolean;
  condicion: CondicionEstudianteMatricula;
  condicionEtiqueta: string;
  situacionOrigen: SituacionAcademicaOrigen;
  situacionOrigenEtiqueta: string;
  procedenciaCurso: string | null;
  procedenciaAnio: number | null;
  procedenciaTexto: string;
  destinoCursoId: string | null;
  destinoCurso: string;
  destinoTexto: string;
  estadoEtiqueta: string;
  resumenLinea: string;
}

/** Detecta si el nombre del período menciona explícitamente un año (solo para validación de consistencia). */
export function extraerAnioDeNombrePeriodo(nombre: string | null | undefined): number | null {
  if (!nombre) return null;
  const m = /\b(20[2-9]\d)\b/.exec(nombre);
  return m ? Number(m[1]) : null;
}

/** Valida que el nombre de un período de matrícula no contradiga su año escolar formal (`anio`). */
export function validarCoherenciaPeriodo(
  anioFormal: number | null | undefined,
  nombrePeriodo: string | null | undefined,
): string | null {
  if (!anioFormal || !nombrePeriodo) return null;
  const anioNombre = extraerAnioDeNombrePeriodo(nombrePeriodo);
  if (anioNombre !== null && anioNombre !== anioFormal) {
    return `El período «${nombrePeriodo.trim()}» tiene configurado año escolar ${anioFormal}, lo que contradice el año ${anioNombre} de su nombre. Crea o activa un período formal con año escolar ${anioNombre} antes de oficializar.`;
  }
  return null;
}

/**
 * Construye la identificación clara y completa de una ficha de matrícula:
 *   · Año escolar de matrícula (siempre desde la columna formal `periodos_matricula.anio`)
 *   · Curso de procedencia (con año)
 *   · Curso de destino (con año)
 *   · Estado de matrícula
 *   · Condición de estudiante nuevo o antiguo
 */
export function identificarMatriculaAnual(
  m: Matricula,
  opciones?: {
    hoy?: string;
    cursoActualAlumnoNombre?: string | null;
  },
): IdentificacionMatriculaAnual {
  const hoy = opciones?.hoy ?? hoyChile();
  const anioActual = Number(hoy.slice(0, 4));
  const { ficha, tieneDatosExtendidos } = extraerFichaExtendida(m);

  const anioColumna = m.periodos_matricula?.anio ?? null;
  const anioEnNombre = extraerAnioDeNombrePeriodo(m.periodos_matricula?.nombre);
  const desfaseAnioPeriodo =
    anioColumna !== null && anioEnNombre !== null && anioEnNombre !== anioColumna
      ? { anioColumna, anioNombre: anioEnNombre }
      : null;
  const alertaPeriodoInconsistente = validarCoherenciaPeriodo(
    anioColumna,
    m.periodos_matricula?.nombre,
  );

  // La columna formal `periodos_matricula.anio` es la única fuente de verdad del año escolar.
  const anioMatricula = anioColumna;

  const esAnioFuturo = anioMatricula !== null && anioMatricula > anioActual;

  const condicion: CondicionEstudianteMatricula =
    tieneDatosExtendidos && ficha.es_estudiante_nuevo
      ? "nuevo"
      : m.alumno_id || ficha.curso_procedencia_nombre || ficha.situacion_academica_origen
        ? "antiguo"
        : tieneDatosExtendidos
          ? "antiguo"
          : "nuevo";

  const condicionEtiqueta = condicion === "nuevo" ? "Estudiante nuevo" : "Estudiante antiguo";

  const situacionOrigen: SituacionAcademicaOrigen =
    m.estado === "retirada"
      ? "retirado"
      : ficha.situacion_academica_origen ||
        (condicion === "antiguo" && m.repite_grado ? "repite" : "");

  const procedenciaAnio = ficha.anio_procedencia
    ? Number(ficha.anio_procedencia) || (anioMatricula ? anioMatricula - 1 : null)
    : anioMatricula
      ? anioMatricula - 1
      : null;

  const procedenciaCurso =
    condicion === "nuevo"
      ? null
      : ficha.curso_procedencia_nombre.trim() ||
        opciones?.cursoActualAlumnoNombre?.trim() ||
        null;

  const procedenciaTexto =
    condicion === "nuevo"
      ? m.colegio_procedencia?.trim()
        ? `Nuevo (${m.colegio_procedencia.trim()})`
        : "Ingreso nuevo"
      : procedenciaCurso
        ? `${procedenciaCurso}${procedenciaAnio ? ` ${procedenciaAnio}` : ""}`
        : `Establecimiento${procedenciaAnio ? ` ${procedenciaAnio}` : ""}`;

  const destinoCursoId = m.curso_asignado_id ?? m.curso_postula_id ?? null;
  const destinoCurso =
    m.cursos_asignado?.nombre ||
    m.cursos_postula?.nombre ||
    ficha.curso_postula_nombre.trim() ||
    "Sin asignar";
  const destinoTexto =
    destinoCurso !== "Sin asignar" && anioMatricula
      ? `${destinoCurso} ${anioMatricula}`
      : destinoCurso;

  const estadoEtiqueta = ESTADO_MATRICULA[m.estado]?.etiqueta ?? m.estado;
  const resumenLinea = [
    anioMatricula ? `Año de matrícula: ${anioMatricula}` : null,
    `Procedencia: ${procedenciaTexto}`,
    `Destino: ${destinoTexto}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    anioMatricula,
    anioPeriodoColumna: anioColumna,
    desfaseAnioPeriodo,
    alertaPeriodoInconsistente,
    esAnioFuturo,
    condicion,
    condicionEtiqueta,
    situacionOrigen,
    situacionOrigenEtiqueta: ETIQUETA_SITUACION_ORIGEN[situacionOrigen],
    procedenciaCurso,
    procedenciaAnio,
    procedenciaTexto,
    destinoCursoId,
    destinoCurso,
    destinoTexto,
    estadoEtiqueta,
    resumenLinea,
  };
}

/**
 * Determina si una matrícula aprobada corresponde exclusivamente a un año escolar futuro respecto
 * de `anioConsultado` (usado para proteger Actas Anuales e Informes históricos de estudiantes sin
 * actividad académica en `anioConsultado`).
 *   · Regla formal principal: `periodoAnio > anioConsultado`.
 *   · Salvaguarda para períodos legados renombrados (p. ej. `anio = 2026` renombrado «Proceso de
 *     Matrícula 2027»): solo excluye fichas aprobadas en diciembre del año consultado o posterior
 *     cuando el estudiante no registra notas ni asistencia en `anioConsultado`.
 */
export function esMatriculaExclusivamenteFutura(params: {
  anioConsultado: number;
  periodoAnio: number | null;
  periodoNombre: string | null;
  fechaAprobacion: string | null;
  materializadaEn?: string | null;
}): boolean {
  const { anioConsultado, periodoAnio, periodoNombre, fechaAprobacion, materializadaEn } = params;
  if (periodoAnio !== null && periodoAnio > anioConsultado) return true;
  if (materializadaEn === null && periodoAnio !== null && periodoAnio > anioConsultado) return true;
  const anioNombre = extraerAnioDeNombrePeriodo(periodoNombre);
  if (
    periodoAnio === anioConsultado &&
    anioNombre !== null &&
    anioNombre > anioConsultado &&
    fechaAprobacion !== null &&
    fechaAprobacion.slice(0, 10) >= `${anioConsultado}-12-01`
  ) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Protección de nómina histórica (Actas Anuales e Informes de notas)
// ---------------------------------------------------------------------------------------------

/**
 * Reconstruye la nómina histórica exacta de `cursoId` para un año escolar (`rango.desde..hasta`),
 * garantizando que:
 *   1. Todo estudiante con calificaciones o asistencias en `cursoId` durante el año se conserva
 *      en esa nómina histórica incluso si después fue promovido a otro curso para el año siguiente.
 *   2. Ningún estudiante ingresado después del cierre (`fecha_ingreso > hasta`) entra al año
 *      anterior.
 *   3. Ningún estudiante que esté actualmente en `cursoId` solo por una matrícula de año futuro
 *      (sin actividad en `cursoId` ese año y con actividad en otro curso o matrícula solo futura)
 *      contamina el curso histórico.
 */
export function resolverNominaHistorica(params: {
  cursoId: string;
  desde: string;
  hasta: string;
  alumnosActualesDelCurso: readonly AlumnoInforme[];
  alumnosConActividadEnCurso: readonly AlumnoInforme[];
  alumnosConActividadEnOtroCurso?: ReadonlySet<string>;
  alumnosSoloMatriculaFutura?: ReadonlySet<string>;
}): AlumnoInforme[] {
  const {
    cursoId,
    desde,
    hasta,
    alumnosActualesDelCurso,
    alumnosConActividadEnCurso,
    alumnosConActividadEnOtroCurso = new Set<string>(),
    alumnosSoloMatriculaFutura = new Set<string>(),
  } = params;

  const porId = new Map<string, AlumnoInforme>();

  // 1. Estudiantes con evidencia académica real (calificaciones o asistencias) en este curso/año:
  //    siempre pertenecen a la nómina histórica, preservando el curso histórico (`cursoId`).
  for (const al of alumnosConActividadEnCurso) {
    porId.set(al.id, { ...al, curso_id: cursoId });
  }

  // 2. Estudiantes actualmente asignados a este curso que aún no tengan registros en el rango:
  //    solo se incluyen si pertenecen efectivamente a este año escolar y no a una matrícula futura.
  for (const al of alumnosActualesDelCurso) {
    if (porId.has(al.id)) continue;
    if (al.fecha_ingreso && al.fecha_ingreso.slice(0, 10) > hasta) continue;
    if (al.retirado_en && al.retirado_en.slice(0, 10) < desde) continue;
    if (alumnosConActividadEnOtroCurso.has(al.id)) continue;
    if (alumnosSoloMatriculaFutura.has(al.id)) continue;
    porId.set(al.id, al);
  }

  return [...porId.values()].sort((a, b) => {
    const na = a.numero_lista ?? Number.MAX_SAFE_INTEGER;
    const nb = b.numero_lista ?? Number.MAX_SAFE_INTEGER;
    return (
      na - nb ||
      a.apellidos.localeCompare(b.apellidos, "es-CL") ||
      a.nombres.localeCompare(b.nombres, "es-CL")
    );
  });
}
