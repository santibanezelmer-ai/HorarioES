// Vista de la planilla de Calificaciones: separación por semestre, resumen anual y navegación por
// grupos de evaluaciones. Solo organiza y presenta las notas ya cargadas; no consulta ni escribe.
//
// Cálculos (sin cambios respecto de lo que ya usa HorarioES):
//   · Promedio de la planilla (vista de un semestre): el mismo promedio ponderado por «ponderacion»
//     que mostraba la planilla, ahora sobre las evaluaciones del semestre elegido.
//   · Vista anual: reglas de «Informes de notas» (src/lib/informes-notas.ts). Promedio semestral =
//     promedio ponderado de las notas con fecha en el semestre; anual = promedio de los promedios
//     semestrales SIN redondear que existan; se muestra con un decimal redondeando 0,05 hacia arriba.
//   · Los semestres son los «Períodos académicos» de Configuración institucional (semestresDelAnio).
import { promedioPonderado, redondear1, semestreDeFecha } from "@/lib/informes-notas";
import type { AnioEscolar } from "@/lib/informes-config";

export type VistaCalificaciones = "s1" | "s2" | "anual" | "fuera";

export const NOMBRE_VISTA: Record<VistaCalificaciones, string> = {
  s1: "Primer semestre",
  s2: "Segundo semestre",
  anual: "Vista anual",
  fuera: "Fuera de semestres",
};

/** Lo mínimo de una evaluación (columna de la planilla) que necesita la vista. */
export interface EvaluacionVista {
  key: string;
  fecha: string; // YYYY-MM-DD
  ponderacion: number;
  notas: Record<string, { nota: number }>; // alumno_id -> nota
}

export interface EvaluacionesPorPeriodo<E extends EvaluacionVista> {
  s1: E[];
  s2: E[];
  /** Evaluaciones con fecha fuera de ambos semestres del año elegido (otro año o entre semestres). */
  fuera: E[];
}

/** Reparte las evaluaciones (ya ordenadas) entre los semestres del año, sin cambiar su orden. */
export function separarPorPeriodo<E extends EvaluacionVista>(
  evaluaciones: readonly E[],
  anio: AnioEscolar,
): EvaluacionesPorPeriodo<E> {
  const salida: EvaluacionesPorPeriodo<E> = { s1: [], s2: [], fuera: [] };
  for (const ev of evaluaciones) {
    const sem = semestreDeFecha(ev.fecha, anio);
    salida[sem ?? "fuera"].push(ev);
  }
  return salida;
}

/** Período del calendario en que cae una fecha (para abrir la vista que corresponde). */
export function vistaDeFecha(fecha: string, anio: AnioEscolar): VistaCalificaciones {
  return semestreDeFecha(fecha, anio) ?? "fuera";
}

/** Vista con que se abre la planilla: el semestre en curso (o el más cercano). */
export function vistaInicial(hoy: string, anio: AnioEscolar): "s1" | "s2" {
  return hoy >= anio.s2.inicio ? "s2" : "s1";
}

/**
 * Promedio de la planilla para un estudiante: promedio ponderado de sus notas en las evaluaciones
 * dadas, con un decimal redondeado con redondear1 (desde ,x5 sube: 6,65 → 6,7), la misma regla de
 * los informes. Antes usaba toFixed(1), que por errores de coma flotante podía dejar 6,65 en 6,6.
 */
export function promedioPlanilla(
  evaluaciones: readonly EvaluacionVista[],
  alumnoId: string,
): string {
  let sum = 0,
    w = 0;
  evaluaciones.forEach((ev) => {
    const n = ev.notas[alumnoId];
    if (!n) return;
    sum += Number(n.nota) * ev.ponderacion;
    w += ev.ponderacion;
  });
  return w ? redondear1(sum / w).toFixed(1) : "—";
}

export interface ResumenAnualAlumno {
  s1: number | null;
  s2: number | null;
  anual: number | null;
}

/** Notas de un estudiante en un conjunto de evaluaciones, con su ponderación. */
function notasDe(evaluaciones: readonly EvaluacionVista[], alumnoId: string) {
  const salida: { nota: number; ponderacion: number }[] = [];
  for (const ev of evaluaciones) {
    const n = ev.notas[alumnoId];
    if (n) salida.push({ nota: Number(n.nota), ponderacion: ev.ponderacion });
  }
  return salida;
}

/** Promedios del estudiante en la vista anual (reglas de Informes de notas, sin redondear). */
export function resumenAnualAlumno(
  porPeriodo: EvaluacionesPorPeriodo<EvaluacionVista>,
  alumnoId: string,
): ResumenAnualAlumno {
  const s1 = promedioPonderado(notasDe(porPeriodo.s1, alumnoId));
  const s2 = promedioPonderado(notasDe(porPeriodo.s2, alumnoId));
  const existentes = [s1, s2].filter((v): v is number => v !== null);
  const anual = existentes.length
    ? existentes.reduce((a, b) => a + b, 0) / existentes.length
    : null;
  return { s1, s2, anual };
}

/** Nota con un decimal (redondeo 0,05 hacia arriba, como los informes) o «—» si no hay. */
export function formatoPromedio(x: number | null): string {
  return x === null ? "—" : redondear1(x).toFixed(1);
}

export interface RangoEvaluaciones {
  /** Índice (base 0) de la primera evaluación visible, ya ajustado al total. */
  inicio: number;
  /** Índice (exclusivo) de la última evaluación visible. */
  fin: number;
  hayAnterior: boolean;
  haySiguiente: boolean;
  /** «Evaluaciones 1–5 de 12», «Evaluación 3 de 3», «Sin evaluaciones». */
  etiqueta: string;
}

/** Ajusta el inicio para que siempre haya una página válida (p. ej. tras eliminar evaluaciones). */
export function ajustarInicio(inicio: number, total: number, tam: number): number {
  if (total <= 0 || tam <= 0) return 0;
  const ultimoInicio = Math.floor((total - 1) / tam) * tam;
  const alineado = Math.floor(Math.max(0, inicio) / tam) * tam;
  return Math.min(alineado, ultimoInicio);
}

/** Grupo de evaluaciones visible desde «inicio» con «tam» columnas por grupo. */
export function rangoEvaluaciones(inicio: number, total: number, tam: number): RangoEvaluaciones {
  const i = ajustarInicio(inicio, total, tam);
  const fin = Math.min(total, i + tam);
  let etiqueta: string;
  if (total === 0) etiqueta = "Sin evaluaciones";
  else if (fin - i === 1) etiqueta = `Evaluación ${i + 1} de ${total}`;
  else etiqueta = `Evaluaciones ${i + 1}–${fin} de ${total}`;
  return { inicio: i, fin, hayAnterior: i > 0, haySiguiente: fin < total, etiqueta };
}

/** Inicio del grupo que contiene la evaluación de índice «indice». */
export function inicioDelGrupo(indice: number, tam: number): number {
  return tam > 0 && indice > 0 ? Math.floor(indice / tam) * tam : 0;
}
