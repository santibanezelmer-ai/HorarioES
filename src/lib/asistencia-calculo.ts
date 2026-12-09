// Cálculo de asistencia de un estudiante: regla única para informes y para cualquier módulo que
// quiera usarla.
//
// Reglas (acordadas con el establecimiento):
//   · Días lectivos: los días en que el CURSO tiene asistencia tomada (al menos un registro), dentro
//     del rango pedido y hasta la fecha de corte. No hay calendario aparte: no se cuentan días sin
//     registro del curso ni días futuros.
//   · Solo cuentan los días dentro del período de matrícula del estudiante (desde su fecha de
//     ingreso y antes de su retiro). Un día fuera de ese período cuenta igualmente si el estudiante
//     tiene un registro propio ese día (el registro manda).
//   · «presente» y «atrasado» = asistencia; «ausente» y «justificado» = inasistencia.
//   · Día lectivo del curso sin registro del estudiante (dentro de su período) = inasistencia.
//   · Porcentaje = asistencias / días lectivos × 100, con los conteos reales (nunca promediando
//     porcentajes parciales).

export type EstadoAsistencia = "presente" | "ausente" | "atrasado" | "justificado";

/** Estados que cuentan como asistencia. */
export const ESTADOS_ASISTIDOS: ReadonlySet<string> = new Set(["presente", "atrasado"]);

export interface RegistroAsistencia {
  alumno_id: string;
  fecha: string; // YYYY-MM-DD
  estado: string;
}

export interface ResultadoAsistencia {
  diasLectivos: number;
  asistencias: number;
  inasistencias: number;
  /** Inasistencias por días del curso sin registro del estudiante (incluidas en inasistencias). */
  sinRegistro: number;
  /** null cuando no hay días lectivos en el período. */
  porcentaje: number | null;
}

export interface RangoAsistencia {
  /** Inicio inclusivo (YYYY-MM-DD). */
  desde: string;
  /** Fin inclusivo (YYYY-MM-DD): el menor entre el fin del período y la fecha de corte. */
  hasta: string;
}

/** Días en que el curso tomó asistencia (fechas distintas de sus registros). */
export function diasConAsistenciaDelCurso(
  registrosCurso: readonly RegistroAsistencia[],
): Set<string> {
  return new Set(registrosCurso.map((r) => r.fecha));
}

/**
 * Asistencia de un estudiante en un rango.
 * @param diasCurso días en que el curso tomó asistencia (ver diasConAsistenciaDelCurso)
 * @param registrosAlumno registros del estudiante (cualquier rango; se filtran aquí)
 * @param ingreso fecha de ingreso (YYYY-MM-DD) o null si no se conoce
 * @param retiro fecha de retiro (YYYY-MM-DD o timestamp) o null si sigue en el curso
 */
export function calcularAsistenciaAlumno(
  diasCurso: ReadonlySet<string>,
  registrosAlumno: readonly RegistroAsistencia[],
  rango: RangoAsistencia,
  ingreso: string | null,
  retiro: string | null,
): ResultadoAsistencia {
  const retiroDia = retiro ? retiro.slice(0, 10) : null;
  const enRango = (f: string) => f >= rango.desde && f <= rango.hasta;
  const matriculado = (f: string) => (!ingreso || f >= ingreso) && (!retiroDia || f < retiroDia);

  const propios = new Map<string, string>();
  for (const r of registrosAlumno) if (enRango(r.fecha)) propios.set(r.fecha, r.estado);

  let diasLectivos = 0;
  let asistencias = 0;
  let sinRegistro = 0;
  const dias = new Set<string>([...diasCurso].filter(enRango));
  for (const f of propios.keys()) dias.add(f); // un registro propio siempre cuenta
  for (const f of dias) {
    const estado = propios.get(f);
    if (estado === undefined && !matriculado(f)) continue;
    diasLectivos++;
    if (estado === undefined) sinRegistro++;
    else if (ESTADOS_ASISTIDOS.has(estado)) asistencias++;
  }
  return {
    diasLectivos,
    asistencias,
    inasistencias: diasLectivos - asistencias,
    sinRegistro,
    porcentaje: diasLectivos ? (asistencias / diasLectivos) * 100 : null,
  };
}
