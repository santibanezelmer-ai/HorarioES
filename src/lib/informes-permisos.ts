// Quién puede generar informes de notas de qué curso. Complementa a RLS (que sigue siendo la
// barrera real sobre los datos): la pantalla solo ofrece y genera cursos permitidos, y vuelve a
// validarlo justo antes de generar cada lote.
import { isPlatformOnly, type AppRole } from "@/lib/roles";

/** Roles de gestión que ven todos los cursos de su establecimiento. */
export const ROLES_GESTION_INFORMES: readonly AppRole[] = ["admin", "direccion", "utp"];

export interface CursoPermiso {
  id: string;
  prof_jefe_id: string | null;
}

export function puedeVerTodosLosCursos(roles: readonly AppRole[]): boolean {
  if (isPlatformOnly([...roles])) return false; // superadmin sin colegio no ve cursos
  return roles.includes("superadmin") || roles.some((r) => ROLES_GESTION_INFORMES.includes(r));
}

/**
 * Cursos para los que el usuario puede generar informes:
 *   · gestión (admin, dirección, UTP; superadmin dentro de un colegio): todos;
 *   · docente: solo los cursos de los que es profesor jefe;
 *   · resto de roles: ninguno.
 */
export function cursosPermitidos<T extends CursoPermiso>(
  roles: readonly AppRole[],
  miDocenteId: string | null | undefined,
  cursos: readonly T[],
): T[] {
  if (puedeVerTodosLosCursos(roles)) return [...cursos];
  if (roles.includes("docente") && miDocenteId) {
    return cursos.filter((c) => c.prof_jefe_id === miDocenteId);
  }
  return [];
}

/** Validación previa a generar: curso permitido y estudiantes de ese curso. */
export function validarGeneracion(
  roles: readonly AppRole[],
  miDocenteId: string | null | undefined,
  curso: CursoPermiso,
  alumnos: readonly { id: string; curso_id: string }[],
  idsPedidos: readonly string[],
): { ok: true } | { ok: false; motivo: string } {
  if (!cursosPermitidos(roles, miDocenteId, [curso]).length) {
    return { ok: false, motivo: "No tienes permiso para generar informes de este curso." };
  }
  if (!idsPedidos.length) return { ok: false, motivo: "Selecciona al menos un estudiante." };
  const delCurso = new Set(alumnos.filter((a) => a.curso_id === curso.id).map((a) => a.id));
  if (idsPedidos.some((id) => !delCurso.has(id))) {
    return { ok: false, motivo: "La selección incluye estudiantes que no pertenecen al curso." };
  }
  return { ok: true };
}
