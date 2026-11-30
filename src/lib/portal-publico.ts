// Enlace al portal público de matrícula del colegio de la sesión.
// Solo devuelve un slug cuando el colegio cargado es el de la sesión y el slug cumple el mismo
// formato que exige el alta de colegios (2–64 caracteres: minúsculas, números y guiones).
// En cualquier otro caso devuelve null y el botón se oculta: nunca hay un valor por defecto.

const FORMATO_SLUG = /^[a-z0-9-]{2,64}$/;

export function slugPortalPublico(
  colegio: { id: string; slug?: string | null } | null | undefined,
  colegioIdSesion: string | null | undefined,
): string | null {
  if (!colegio || !colegioIdSesion) return null;
  // Aislamiento multicolegio: el slug debe pertenecer al colegio de la sesión.
  if (colegio.id !== colegioIdSesion) return null;
  const slug = colegio.slug;
  if (typeof slug !== "string" || !FORMATO_SLUG.test(slug)) return null;
  return slug;
}
