// Cálculo de las fichas de «Informes de notas» (semestre 1, semestre 2 y anual).
// Solo lectura: trabaja sobre las calificaciones y la asistencia ya registradas; no completa notas
// faltantes ni redondea antes de tiempo.
//
// Reglas (iguales a las planillas del establecimiento y al sistema):
//   · Promedio de asignatura en un semestre: promedio ponderado por «ponderacion» (con
//     ponderaciones iguales es el PROMEDIO simple de la planilla). Sin notas → vacío.
//   · Promedio general del semestre: promedio de los promedios de asignatura numéricos con nota.
//   · Anual por asignatura: promedio de los promedios semestrales SIN redondear que existan
//     (si falta un semestre, queda el otro, como el PROMEDIO de la planilla).
//   · Promedio por semestre (fila del informe anual): promedio de los promedios semestrales de las
//     asignaturas; su columna anual es el promedio de ambos.
//   · Promedio general anual: promedio de los promedios anuales de asignatura.
//   · Asignaturas conceptuales (Orientación, Religión): no entran en ningún cálculo; la ficha deja
//     el espacio para completar a mano el concepto (MB, B, S, I).
//   · Se muestra con un decimal, redondeando 0,05 hacia arriba sobre el valor decimal (no binario).
//   · Solo se consideran notas con fecha dentro del semestre y hasta la fecha de corte.
import type { AnioEscolar } from "@/lib/informes-config";

export type PeriodoInforme = "s1" | "s2" | "anual";

export const NOMBRE_PERIODO: Record<PeriodoInforme, string> = {
  s1: "Primer semestre",
  s2: "Segundo semestre",
  anual: "Anual",
};

/** Columnas mínimas de notas en la ficha semestral (como la planilla). */
export const COLUMNAS_NOTAS_MIN = 8;

export interface NotaRegistrada {
  asignatura_id: string;
  nota: number;
  ponderacion: number | null;
  fecha: string; // YYYY-MM-DD
  descripcion?: string | null;
  created_at?: string | null;
}

export interface AsignaturaInforme {
  id: string;
  nombre: string;
  orden: number;
}

export interface FilaAsignatura {
  asignatura: AsignaturaInforme;
  conceptual: boolean;
  /** Notas del semestre del informe, en orden cronológico (solo informes semestrales). */
  notas: number[];
  promedio: number | null; // semestre del informe (semestrales)
  s1: number | null;
  s2: number | null;
  anual: number | null;
}

export interface ResultadoNotas {
  filas: FilaAsignatura[];
  /** Promedio general del semestre (semestrales) o promedio general anual (anual). */
  promedioGeneral: number | null;
  /** Solo anual: fila «Promedio por semestre». */
  promedioSemestre1: number | null;
  promedioSemestre2: number | null;
  promedioSemestresAnual: number | null;
  /** Cantidad de columnas de notas a dibujar (≥ 8). */
  columnasNotas: number;
  /** Notas del estudiante que quedaron fuera de ambos semestres (para avisar en pantalla). */
  notasFueraDeSemestre: number;
}

/** Redondeo a un decimal, 0,05 hacia arriba, sobre la representación decimal (6,35 → 6,4). */
export function redondear1(x: number): number {
  const escalado = Number((x * 10).toPrecision(12));
  return Math.floor(escalado + 0.5) / 10;
}

/** Texto con un decimal y coma decimal (6.5 → «6,5»). */
export function formatoNota(x: number | null): string {
  return x === null ? "" : redondear1(x).toFixed(1).replace(".", ",");
}

/** Porcentaje entero (94,4 → «94%»). */
export function formatoPorcentaje(x: number | null): string {
  return x === null ? "—" : `${Math.floor(Number(x.toPrecision(12)) + 0.5)}%`;
}

function promedio(valores: readonly number[]): number | null {
  return valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null;
}

export function promedioPonderado(
  notas: readonly { nota: number; ponderacion: number | null }[],
): number | null {
  let suma = 0;
  let peso = 0;
  for (const n of notas) {
    const w = Number(n.ponderacion ?? 1) || 1;
    suma += Number(n.nota) * w;
    peso += w;
  }
  return peso ? suma / peso : null;
}

/** Asignaturas de concepto (no numéricas): Orientación y Religión. */
export function esConceptual(nombre: string): boolean {
  return /orientaci[oó]n|religi[oó]n/i.test(nombre);
}

/**
 * Bloques horarios o talleres complementarios que no corresponden a asignaturas calificables
 * en Informes de notas ni en Actas Anuales (p. ej. «Lectura», «Taller», «Taller jec»).
 */
export function esExcluidaDeInformes(nombre: string): boolean {
  const normalizado = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  return /\blectura\b|\btaller(?:es)?\b/.test(normalizado);
}

export function semestreDeFecha(fecha: string, anio: AnioEscolar): "s1" | "s2" | null {
  if (fecha >= anio.s1.inicio && fecha <= anio.s1.fin) return "s1";
  if (fecha >= anio.s2.inicio && fecha <= anio.s2.fin) return "s2";
  return null;
}

/** Fecha de cierre oficial del período seleccionado (S1 → fin S1; S2/Anual → fin S2). */
export function finDelPeriodo(periodo: PeriodoInforme, anio: AnioEscolar): string {
  return periodo === "s1" ? anio.s1.fin : anio.s2.fin;
}

/**
 * Tope máximo permitido para la fecha de corte: permite alcanzar la fecha oficial de cierre del
 * período (p. ej. notas con fecha administrativa de cierre) sin abrir fechas posteriores.
 */
export function fechaMaximaCorte(periodo: PeriodoInforme, anio: AnioEscolar, hoy: string): string {
  const fin = finDelPeriodo(periodo, anio);
  return fin > hoy ? fin : hoy;
}

function fechaDMY(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

/** Valida la fecha de corte respecto al inicio y cierre oficial del período seleccionado. */
export function validarFechaCorte(
  corte: string,
  periodo: PeriodoInforme,
  anio: AnioEscolar,
  hoy: string,
): string | null {
  const desde = periodo === "s2" ? anio.s2.inicio : anio.s1.inicio;
  const fin = finDelPeriodo(periodo, anio);
  const max = fechaMaximaCorte(periodo, anio, hoy);
  if (corte > max) {
    return fin > hoy
      ? `La fecha de corte no puede ser posterior al cierre del período (${fechaDMY(fin)}).`
      : "La fecha de corte no puede ser posterior a hoy.";
  }
  if (corte < desde) {
    return `La fecha de corte es anterior al inicio del período (${fechaDMY(desde)}).`;
  }
  return null;
}

/** Rango de fechas del informe (inclusivo), limitado por la fecha de corte. */
export function rangoDelPeriodo(periodo: PeriodoInforme, anio: AnioEscolar, corte: string) {
  const desde = periodo === "s2" ? anio.s2.inicio : anio.s1.inicio;
  const fin = finDelPeriodo(periodo, anio);
  return { desde, hasta: corte < fin ? corte : fin };
}

/**
 * Notas de un estudiante para el informe.
 * @param notas calificaciones del estudiante (cualquier fecha; se filtran por semestre y corte)
 * @param asignaturas asignaturas a mostrar, en el orden de la ficha
 */
export function calcularNotas(
  periodo: PeriodoInforme,
  asignaturas: readonly AsignaturaInforme[],
  notas: readonly NotaRegistrada[],
  anio: AnioEscolar,
  corte: string,
): ResultadoNotas {
  const porAsig = new Map<string, { s1: NotaRegistrada[]; s2: NotaRegistrada[] }>();
  let fuera = 0;
  for (const n of notas) {
    if (n.fecha > corte) continue; // registros posteriores a la fecha de corte no existen para el informe
    const sem = semestreDeFecha(n.fecha, anio);
    if (!sem) {
      fuera++;
      continue;
    }
    const g = porAsig.get(n.asignatura_id) ?? { s1: [], s2: [] };
    g[sem].push(n);
    porAsig.set(n.asignatura_id, g);
  }
  const cronologico = (a: NotaRegistrada, b: NotaRegistrada) =>
    a.fecha.localeCompare(b.fecha) ||
    (a.descripcion ?? "").localeCompare(b.descripcion ?? "", "es-CL", { numeric: true }) ||
    (a.created_at ?? "").localeCompare(b.created_at ?? "");

  const filas: FilaAsignatura[] = asignaturas
    .filter((asignatura) => !esExcluidaDeInformes(asignatura.nombre))
    .map((asignatura) => {
      const conceptual = esConceptual(asignatura.nombre);
      const g = porAsig.get(asignatura.id) ?? { s1: [], s2: [] };
      if (conceptual) {
        return { asignatura, conceptual, notas: [], promedio: null, s1: null, s2: null, anual: null };
      }
    const s1 = promedioPonderado(g.s1);
    const s2 = promedioPonderado(g.s2);
    const delPeriodo = periodo === "s2" ? g.s2 : g.s1;
    return {
      asignatura,
      conceptual,
      notas:
        periodo === "anual" ? [] : [...delPeriodo].sort(cronologico).map((n) => Number(n.nota)),
      promedio: periodo === "s1" ? s1 : periodo === "s2" ? s2 : null,
      s1,
      s2,
      anual: promedio([s1, s2].filter((v): v is number => v !== null)),
    };
  });

  const numericas = filas.filter((f) => !f.conceptual);
  const valores = (k: "promedio" | "s1" | "s2" | "anual") =>
    numericas.map((f) => f[k]).filter((v): v is number => v !== null);

  const promedioSemestre1 = periodo === "anual" ? promedio(valores("s1")) : null;
  const promedioSemestre2 = periodo === "anual" ? promedio(valores("s2")) : null;
  return {
    filas,
    promedioGeneral:
      periodo === "anual" ? promedio(valores("anual")) : promedio(valores("promedio")),
    promedioSemestre1,
    promedioSemestre2,
    promedioSemestresAnual: promedio(
      [promedioSemestre1, promedioSemestre2].filter((v): v is number => v !== null),
    ),
    columnasNotas: Math.max(COLUMNAS_NOTAS_MIN, ...filas.map((f) => f.notas.length)),
    notasFueraDeSemestre: fuera,
  };
}

/** «4° Básico» → «4° AÑO DE ENSEÑANZA BÁSICA»; otros nombres se muestran tal cual. */
export function nivelOficial(nombreCurso: string): string {
  const m = /^\s*(\d+)\s*°?\s*(?:a[nñ]o\s*)?(b[aá]sic|medi)/i.exec(nombreCurso);
  if (!m) return nombreCurso.toUpperCase();
  return `${m[1]}° AÑO DE ENSEÑANZA ${/^b/i.test(m[2]) ? "BÁSICA" : "MEDIA"}`;
}
