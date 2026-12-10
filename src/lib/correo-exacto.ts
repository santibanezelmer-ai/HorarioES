/**
 * Comparación exacta de correos para vincular cuentas con apoderados, docentes e invitaciones.
 *
 * Reglas:
 * - Un correo se normaliza con trim + minúsculas. Solo dos correos normalizados idénticos coinciden.
 * - Las consultas a la base nunca deciden por sí solas: `ilike` sirve solo como prefiltro
 *   (insensible a mayúsculas) con los comodines escapados, y el resultado se confirma siempre
 *   con `mismoCorreo` en el servidor. Así, ni `%`, `_` o `*` dentro de un correo, ni una
 *   subcadena (`ia@x.cl` dentro de `maria@x.cl`), pueden dar acceso a datos ajenos.
 * - Nunca se construyen filtros `.or()` con texto del usuario.
 */

const CORREO = /^[^\s@,;<>()"'\\]+@[^\s@,;<>()"'\\]+\.[^\s@,;<>()"'\\]+$/;

/** Correo normalizado, o null si el valor no es un correo con forma válida. */
export function normalizarCorreo(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const c = valor.trim().toLowerCase();
  return CORREO.test(c) ? c : null;
}

/** true solo si ambos valores son correos válidos e idénticos tras normalizar. */
export function mismoCorreo(a: unknown, b: unknown): boolean {
  const na = normalizarCorreo(a);
  return na !== null && na === normalizarCorreo(b);
}

/**
 * Patrón para `ilike` que equivale a igualdad insensible a mayúsculas: escapa `\`, `%` y `_`.
 * (PostgREST además trata `*` como `%`; ese caso lo descarta la verificación con `mismoCorreo`.)
 */
export function patronIgualdad(correo: string): string {
  return correo.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Patrón para `ilike` que busca el correo dentro de un texto libre (solo prefiltro). */
export function patronContiene(correo: string): string {
  return `%${patronIgualdad(correo)}%`;
}

/** Correos (normalizados) que aparecen en un texto libre, p. ej. el campo `alumnos.apoderado`. */
export function correosEnTexto(texto: unknown): string[] {
  if (typeof texto !== "string") return [];
  const encontrados = texto.match(/[^\s@,;:<>()"'[\]\\/|]+@[^\s@,;:<>()"'[\]\\/|]+/g) ?? [];
  const out = new Set<string>();
  for (const e of encontrados) {
    const n = normalizarCorreo(e.replace(/[.-]+$/, ""));
    if (n) out.add(n);
  }
  return [...out];
}

/** true si el texto libre contiene exactamente ese correo como dirección completa. */
export function textoContieneCorreo(texto: unknown, correo: string): boolean {
  const n = normalizarCorreo(correo);
  return n !== null && correosEnTexto(texto).includes(n);
}

/** Estados de matrícula que acreditan la relación apoderado–estudiante para ver su información. */
export const ESTADOS_MATRICULA_VIGENTE = ["aprobada"] as const;

/** Estados de matrícula que no permiten activar una cuenta de apoderado. */
export const ESTADOS_MATRICULA_EXCLUIDOS = ["rechazada", "retirada", "borrador"] as const;
