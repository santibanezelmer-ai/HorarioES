// Modelo de cada ficha de «Informes de notas»: reúne encabezado, texto oficial, notas, asistencia y
// fecha de corte. Es puro (sin red ni DOM) para poder probarlo y para que la vista previa, la
// descarga y la impresión usen exactamente el mismo contenido.
import {
  calcularAsistenciaAlumno,
  type RegistroAsistencia,
  type ResultadoAsistencia,
} from "@/lib/asistencia-calculo";
import type { AnioEscolar, ConfigInformes } from "@/lib/informes-config";
import {
  calcularNotas,
  nivelOficial,
  rangoDelPeriodo,
  type AsignaturaInforme,
  type NotaRegistrada,
  type PeriodoInforme,
  type ResultadoNotas,
} from "@/lib/informes-notas";

export interface FichaInforme {
  alumnoId: string;
  periodo: PeriodoInforme;
  anio: number;
  encabezado: {
    nombreOficial: string;
    provincia: string;
    comuna: string;
    rbd: string;
  };
  /** Texto oficial previo al nombre del estudiante. */
  textoOficial: string;
  nombreEstudiante: string;
  /** «ALUMNO/A DE 4° AÑO DE ENSEÑANZA BÁSICA DE ACUERDO AL PLAN Y PROGRAMA DE ESTUDIOS.» */
  textoNivel: string;
  titulo: string;
  notas: ResultadoNotas;
  asistencia: ResultadoAsistencia;
  /** YYYY-MM-DD */
  fechaCorte: string;
  fechaEmision: string;
  profesorJefe: string | null;
  /** Avisos para la pantalla (no se imprimen). */
  avisos: string[];
}

export interface EntradaFicha {
  periodo: PeriodoInforme;
  anioNumero: number;
  anio: AnioEscolar;
  corte: string;
  emision: string;
  config: ConfigInformes;
  nombreColegio: string;
  cursoNombre: string;
  profesorJefe: string | null;
  asignaturas: readonly AsignaturaInforme[];
  alumno: {
    id: string;
    nombres: string;
    apellidos: string;
    fecha_ingreso: string | null;
    retirado_en: string | null;
  };
  notas: readonly NotaRegistrada[];
  asistencia: readonly RegistroAsistencia[];
  diasCurso: ReadonlySet<string>;
}

const TITULO: Record<PeriodoInforme, string> = {
  s1: "NOTAS PRIMER SEMESTRE",
  s2: "NOTAS SEGUNDO SEMESTRE",
  anual: "NOTAS ANUAL",
};

const mayus = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleUpperCase("es-CL");

/** Texto oficial; omite las partes que el colegio aún no configuró. */
export function textoOficial(nombre: string, config: ConfigInformes): string {
  const partes = [`EL ESTABLECIMIENTO EDUCACIONAL ${mayus(nombre)}`];
  partes.push(
    config.decreto
      ? `RECONOCIDO OFICIALMENTE POR EL MINISTERIO DE EDUCACIÓN DE CHILE, SEGÚN DECRETO ${mayus(config.decreto)}`
      : "RECONOCIDO OFICIALMENTE POR EL MINISTERIO DE EDUCACIÓN DE CHILE",
  );
  if (config.rbd) partes.push(`ROL BASE DE DATOS N° ${config.rbd.trim()}`);
  return `${partes.join(", ")}, OTORGA EL SIGUIENTE INFORME EDUCACIONAL A:`;
}

export function construirFicha(e: EntradaFicha): FichaInforme {
  const nombreOficial = e.config.nombre_oficial || e.nombreColegio;
  const notas = calcularNotas(e.periodo, e.asignaturas, e.notas, e.anio, e.corte);
  const rango = rangoDelPeriodo(e.periodo, e.anio, e.corte);
  const asistencia = calcularAsistenciaAlumno(
    e.diasCurso,
    e.asistencia,
    rango,
    e.alumno.fecha_ingreso,
    e.alumno.retirado_en,
  );
  const nombreEstudiante = mayus(`${e.alumno.nombres} ${e.alumno.apellidos}`);
  const avisos: string[] = [];
  if (notas.notasFueraDeSemestre) {
    avisos.push(
      `${notas.notasFueraDeSemestre} nota(s) con fecha fuera de los semestres no se consideran.`,
    );
  }
  if (asistencia.sinRegistro) {
    avisos.push(
      `${asistencia.sinRegistro} día(s) con asistencia del curso sin registro del estudiante (cuentan como inasistencia).`,
    );
  }
  if (asistencia.diasLectivos === 0)
    avisos.push("Sin días con asistencia registrada en el período.");
  const sinNotas = notas.filas.filter(
    (f) => !f.conceptual && (e.periodo === "anual" ? f.anual === null : f.promedio === null),
  ).length;
  if (sinNotas)
    avisos.push(`${sinNotas} asignatura(s) sin calificaciones en el período (quedan en blanco).`);

  return {
    alumnoId: e.alumno.id,
    periodo: e.periodo,
    anio: e.anioNumero,
    encabezado: {
      nombreOficial: mayus(nombreOficial),
      provincia: mayus(e.config.provincia),
      comuna: mayus(e.config.comuna),
      rbd: e.config.rbd.trim(),
    },
    textoOficial: textoOficial(nombreOficial, e.config),
    nombreEstudiante,
    textoNivel: `ALUMNO/A DE ${nivelOficial(e.cursoNombre)} DE ACUERDO AL PLAN Y PROGRAMA DE ESTUDIOS.`,
    titulo: `${TITULO[e.periodo]} AÑO ${e.anioNumero}`,
    notas,
    asistencia,
    fechaCorte: e.corte,
    fechaEmision: e.emision,
    profesorJefe: e.profesorJefe,
    avisos,
  };
}

/** «2026-12-09» → «09/12/2026». */
export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export const ZONA_HORARIA_CHILE = "America/Santiago";

/**
 * Fecha actual en zona horaria oficial de Chile (America/Santiago), formato YYYY-MM-DD.
 * Evita desfases cuando el navegador o el servidor operan en UTC u otra zona horaria.
 */
export function hoyChile(ahora = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_HORARIA_CHILE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ahora);
  const get = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Alias compatible: fecha de hoy en horario de Chile (YYYY-MM-DD). */
export function hoyLocal(ahora = new Date()): string {
  return hoyChile(ahora);
}
