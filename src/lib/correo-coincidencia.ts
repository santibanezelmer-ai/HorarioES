// Comparación EXACTA de correos (sin distinguir mayúsculas) para vincular cuentas con fichas.
//
// Antes se comparaba con `ilike` sin escapar: en un patrón LIKE «_» y «%» son comodines, así que
// la cuenta «ana_rojas@…» coincidía con «ana.rojas@…», y el campo libre alumnos.apoderado se
// buscaba por subcadena («a@x.cl» coincidía con «maria@x.cl»). Regla de este módulo: la consulta a
// la base solo trae CANDIDATOS (patrón escapado) y la decisión se toma aquí, comparando el correo
// normalizado completo.

/** Correo normalizado: sin espacios en los extremos y en minúsculas. Vacío → "". */
export function normalizarCorreo(correo: string | null | undefined): string {
  return (correo ?? "").trim().toLowerCase();
}

/** true solo si ambos correos son iguales una vez normalizados (y no están vacíos). */
export function mismoCorreo(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizarCorreo(a);
  return x !== "" && x === normalizarCorreo(b);
}

/**
 * Patrón para `ilike` que equivale a igualdad sin mayúsculas: escapa «\», «%» y «_».
 * (PostgREST además convierte «*» en «%»; eso solo puede traer candidatos de más, que la
 * comparación exacta posterior descarta.)
 */
export function patronIlike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => "\\" + c);
}

/** Valor entre comillas para filtros `.or()` de PostgREST (escapa «\» y «"»). */
function valorOr(valor: string): string {
  return `"${valor.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Filtro `.or()` que trae filas candidatas donde alguna de las columnas coincide con el correo. */
export function filtroOrCorreo(columnas: string[], correo: string): string {
  const valor = valorOr(patronIlike(normalizarCorreo(correo)));
  return columnas.map((c) => `${c}.ilike.${valor}`).join(",");
}

// Mismo criterio que c1_rls (SQL): secuencias sin espacios ni separadores alrededor de una «@».
const RE_CORREO = /[^\s@,;:<>()"'[\]\\/|]+@[^\s@,;:<>()"'[\]\\/|]+/g;

/** Correos que aparecen en un texto libre (p. ej. alumnos.apoderado), normalizados. */
export function extraerCorreos(texto: string | null | undefined): string[] {
  return (normalizarCorreo(texto).match(RE_CORREO) ?? []).map((c) => c.replace(/[.-]+$/, ""));
}

/** true si el texto libre contiene EXACTAMENTE ese correo (no una subcadena de otro). */
export function textoContieneCorreo(texto: string | null | undefined, correo: string): boolean {
  const c = normalizarCorreo(correo);
  return c !== "" && extraerCorreos(texto).includes(c);
}

/** Patrón `ilike` para traer candidatos de un texto libre que contenga el correo. */
export function patronCandidatoEnTexto(correo: string): string {
  return `%${patronIlike(normalizarCorreo(correo))}%`;
}
