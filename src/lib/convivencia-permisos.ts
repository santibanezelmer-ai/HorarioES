// Permisos de la pantalla Convivencia (/convivencia), alineados con RLS de public.anotaciones:
//   · Eliminar: la política anotaciones_delete_priv exige can_edit = superadmin, admin, editor o
//     utp en el colegio. Dirección e inspectoría NO pueden borrar por RLS; el botón se oculta
//     para no simular un borrado que la base de datos rechaza (afectaría a 0 filas).
//   · Solo docente (C2, migración 06): rol docente en el colegio activo, ninguno de gestión
//     (admin, direccion, inspectoria, utp, editor) y no superadmin. Solo puede registrar
//     anotaciones de alumnos de sus cursos: profesor jefe o bloques de horario (titular o asistente).
import type { AppRole } from "@/lib/roles";

export interface FilaRol {
  role: AppRole;
  colegio_id: string | null;
}

const GESTION: AppRole[] = ["admin", "direccion", "inspectoria", "utp", "editor"];
const BORRAN: AppRole[] = ["admin", "editor", "utp"];

/** Roles efectivos en el colegio activo; superadmin solo cuenta si es global (colegio_id nulo). */
export function rolesEnColegio(filas: FilaRol[], colegioId: string | null | undefined): AppRole[] {
  const out = new Set<AppRole>();
  for (const f of filas) {
    if (f.role === "superadmin") {
      if (f.colegio_id === null) out.add("superadmin");
    } else if (colegioId && f.colegio_id === colegioId) out.add(f.role);
  }
  return [...out];
}

/** Mismo criterio que c2_rls.c2_colegios_docente_solo(). */
export function esSoloDocente(roles: AppRole[]): boolean {
  return (
    roles.includes("docente") &&
    !roles.includes("superadmin") &&
    !roles.some((r) => GESTION.includes(r))
  );
}

/** Mismo criterio que public.can_edit (política anotaciones_delete_priv). */
export function puedeEliminarAnotaciones(roles: AppRole[]): boolean {
  return roles.includes("superadmin") || roles.some((r) => BORRAN.includes(r));
}

/** Cursos asignados: profesor jefe o bloques de horario como titular o asistente. */
export function cursosAsignados(
  docenteId: string | null | undefined,
  cursos: Array<{ id: string; prof_jefe_id: string | null }>,
  bloques: Array<{ curso_id: string; docente_id: string | null; asistente_id: string | null }>,
): Set<string> {
  const out = new Set<string>();
  if (!docenteId) return out;
  for (const c of cursos) if (c.prof_jefe_id === docenteId) out.add(c.id);
  for (const b of bloques)
    if (b.docente_id === docenteId || b.asistente_id === docenteId) out.add(b.curso_id);
  return out;
}

/** Alumnos que el usuario puede elegir al registrar: todos, o solo los de sus cursos si es solo docente. */
export function alumnosSeleccionables<T extends { curso_id: string | null }>(
  alumnos: T[],
  soloDocente: boolean,
  misCursos: Set<string>,
): T[] {
  if (!soloDocente) return alumnos;
  return alumnos.filter((a) => a.curso_id !== null && misCursos.has(a.curso_id));
}
