// Datos para los informes de notas. Todo sale de colegios.config, sin tablas nuevas:
//   · config.informes: datos institucionales del encabezado (nombre oficial, provincia, comuna,
//     RBD y decreto). Se editan en Configuración institucional.
//   · config.periodos: los «Períodos académicos» que ya existen en Configuración institucional.
//     Los dos períodos de un año son el primer y el segundo semestre (no se duplican fechas).
// Sin zod a propósito: este módulo lo importa use-colegio-config, que se carga en toda la app.

export interface ConfigInformes {
  /** Nombre oficial que aparece en el encabezado y en el texto del informe. */
  nombre_oficial: string;
  provincia: string;
  comuna: string;
  /** Rol base de datos (RBD), p. ej. 12345-6. */
  rbd: string;
  /** Decreto de reconocimiento oficial, p. ej. «N° 1234 DE 1990». */
  decreto: string;
  /** Dirección y teléfono del establecimiento (encabezado de la ficha de matrícula). */
  direccion: string;
  telefono: string;
}

const LARGO_MAXIMO: Record<keyof ConfigInformes, number> = {
  nombre_oficial: 160,
  provincia: 80,
  comuna: 80,
  rbd: 20,
  decreto: 80,
  direccion: 120,
  telefono: 40,
};

export const CONFIG_INFORMES_VACIA: ConfigInformes = {
  nombre_oficial: "",
  provincia: "",
  comuna: "",
  rbd: "",
  decreto: "",
  direccion: "",
  telefono: "",
};

/** Lee config.informes sin fallar: valores ausentes o inválidos quedan vacíos. */
export function leerConfigInformes(config: unknown): ConfigInformes {
  const bruto =
    config && typeof config === "object" ? (config as Record<string, unknown>).informes : undefined;
  const salida = { ...CONFIG_INFORMES_VACIA };
  if (!bruto || typeof bruto !== "object") return salida;
  for (const k of Object.keys(LARGO_MAXIMO) as (keyof ConfigInformes)[]) {
    const v = (bruto as Record<string, unknown>)[k];
    if (typeof v === "string") salida[k] = v.trim().slice(0, LARGO_MAXIMO[k]);
  }
  return salida;
}

export interface Semestre {
  nombre: string;
  inicio: string; // YYYY-MM-DD
  fin: string; // YYYY-MM-DD
}
export interface AnioEscolar {
  s1: Semestre;
  s2: Semestre;
}

export interface PeriodoConfigurado {
  nombre: string;
  inicio: string;
  fin: string;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Años que tienen períodos académicos configurados (por la fecha de inicio). */
export function aniosConPeriodos(periodos: readonly PeriodoConfigurado[] | undefined): number[] {
  const anios = new Set<number>();
  for (const p of periodos ?? []) if (FECHA.test(p.inicio)) anios.add(Number(p.inicio.slice(0, 4)));
  return [...anios].sort((a, b) => b - a);
}

/**
 * Primer y segundo semestre de un año a partir de los «Períodos académicos» configurados.
 * Si el año tiene exactamente dos períodos, son el 1° y el 2° semestre por orden de fecha. Si tiene
 * más, se eligen los que se llaman «… semestre» con 1/primer y 2/segundo. Si no se puede decidir
 * con seguridad, se devuelve el motivo (no se adivinan fechas).
 */
export function semestresDelAnio(
  periodos: readonly PeriodoConfigurado[] | undefined,
  anio: number,
): { ok: true; anio: AnioEscolar } | { ok: false; motivo: string } {
  const delAnio = (periodos ?? [])
    .filter((p) => FECHA.test(p.inicio) && FECHA.test(p.fin) && p.inicio.startsWith(`${anio}-`))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
  let s1: PeriodoConfigurado | undefined;
  let s2: PeriodoConfigurado | undefined;
  if (delAnio.length === 2) {
    [s1, s2] = delAnio;
  } else {
    const sem = delAnio.filter((p) => /semestre/i.test(p.nombre));
    // «1°», «1º», «1er», «1ro», «primer», «I» (sin confundir con dígitos de un año como 2026)
    s1 = sem.find((p) => /\bprimero?\b|(^|\D)1(°|º|er|ro)?(?!\d)|\bi\b/i.test(p.nombre));
    s2 = sem.find((p) => /\bsegundo\b|(^|\D)2(°|º|do)?(?!\d)|\bii\b/i.test(p.nombre));
  }
  const ayuda =
    "Configura el primer y el segundo semestre en Configuración institucional → Períodos académicos.";
  if (!s1 || !s2) {
    return {
      ok: false,
      motivo: delAnio.length
        ? `No se pudieron identificar los dos semestres de ${anio} entre ${delAnio.length} períodos. ${ayuda}`
        : `No hay períodos académicos configurados para ${anio}. ${ayuda}`,
    };
  }
  if (s1.inicio > s1.fin || s2.inicio > s2.fin || s1.fin >= s2.inicio) {
    return {
      ok: false,
      motivo: `Las fechas de los semestres de ${anio} se superponen o están invertidas. ${ayuda}`,
    };
  }
  return { ok: true, anio: { s1: { ...s1 }, s2: { ...s2 } } };
}
