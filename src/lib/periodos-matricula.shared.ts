// Utilidades compartidas (cliente y servidor) para Períodos de Matrícula.
// Todos los cálculos de fecha utilizan la zona horaria oficial de Chile (America/Santiago).

export const ZONA_HORARIA_CHILE = "America/Santiago";

export interface PeriodoVigenciaMin {
  activo: boolean;
  fecha_inicio: string;
  fecha_fin: string | null;
}

export type EstadoVigenciaPeriodo = "abierto" | "programado" | "vencido" | "cerrado";

export type EstadoRealPortal =
  | "abierto"
  | "programado"
  | "vencido"
  | "cerrado"
  | "mantenimiento"
  | "colegio_inactivo";

/**
 * Devuelve la fecha actual en Chile (America/Santiago) en formato YYYY-MM-DD.
 * Nunca depende de la zona horaria local del dispositivo o servidor.
 */
export function fechaHoyChileISO(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_HORARIA_CHILE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/**
 * Extrae y valida una fecha calendario real YYYY-MM-DD.
 * Tolera cadenas con sufijo horario ISO (timestamptz, ej. "2026-12-03T00:00:00+00:00")
 * y rechaza fechas imposibles como "2026-02-31" o "2026-13-01".
 */
export function extraerFechaISO(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const m = String(valor).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const dt = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    dt.getUTCFullYear() !== anio ||
    dt.getUTCMonth() !== mes - 1 ||
    dt.getUTCDate() !== dia
  ) {
    return null;
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function formatearFechaCL(iso: string | null | undefined): string {
  if (!iso) return "Sin fecha límite";
  const limpia = extraerFechaISO(iso);
  if (!limpia) return iso;
  const [y, m, d] = limpia.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Evalúa si un período de matrícula está abierto, programado, vencido o cerrado
 * usando la fecha oficial de Chile y normalizando cualquier timestamp a YYYY-MM-DD.
 */
export function evaluarEstadoPeriodo(
  periodo: PeriodoVigenciaMin | null | undefined,
  hoyChile: string = fechaHoyChileISO()
): EstadoVigenciaPeriodo {
  if (!periodo || !periodo.activo) return "cerrado";
  const inicio = extraerFechaISO(periodo.fecha_inicio);
  const fin = extraerFechaISO(periodo.fecha_fin);
  if (inicio && hoyChile < inicio) return "programado";
  if (fin && hoyChile > fin) return "vencido";
  return "abierto";
}

/**
 * Calcula el estado efectivo y real del portal público de matrícula,
 * combinando mantenimiento global, estado del colegio y vigencia del período.
 * Garantiza que el panel administrativo y el portal público muestren exactamente lo mismo.
 */
export function evaluarEstadoRealPortal(params: {
  periodoActivo: PeriodoVigenciaMin | null | undefined;
  colegioActivo: boolean;
  modoPortal: "activo" | "mantenimiento" | null;
  hoyChile?: string;
}): EstadoRealPortal {
  if (params.modoPortal !== "activo") return "mantenimiento";
  if (!params.colegioActivo) return "colegio_inactivo";
  return evaluarEstadoPeriodo(params.periodoActivo, params.hoyChile ?? fechaHoyChileISO());
}
