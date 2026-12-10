// Permisos de la pantalla Convivencia (/convivencia), alineados con RLS de public.anotaciones:
//   · Eliminar: la política anotaciones_delete_priv exige can_edit = superadmin, admin, editor o
//     utp en el colegio. Dirección e inspectoría NO pueden borrar por RLS; el botón se oculta
//     para no simular un borrado que la base de datos rechaza (afectaría a 0 filas).
//   · Solo docente (C2, migración 06): rol docente en el colegio activo, ninguno de gestión
//     (admin, direccion, inspectoria, utp, editor) y no superadmin. Solo puede registrar
//     anotaciones de alumnos de sus cursos: profesor jefe o bloques de horario (titular o asistente).
//   · Reemplazo vigente (C2, decisión D): el docente reemplazante toma temporalmente los cursos
//     del titular durante el período del reemplazo. Mismo criterio que c2_rls.c2_slots_reemplazo()
//     y c2_rls.c2_cursos_reemplazo(); la base de datos es la que decide, esto solo ordena la UI.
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

interface CursoJefe {
  id: string;
  prof_jefe_id: string | null;
}
interface BloqueCurso {
  curso_id: string;
  docente_id: string | null;
  asistente_id: string | null;
  asignatura_id?: string | null;
}

/** Cursos asignados: profesor jefe o bloques de horario como titular o asistente. */
export function cursosAsignados(
  docenteId: string | null | undefined,
  cursos: CursoJefe[],
  bloques: BloqueCurso[],
): Set<string> {
  const out = new Set<string>();
  if (!docenteId) return out;
  for (const c of cursos) if (c.prof_jefe_id === docenteId) out.add(c.id);
  for (const b of bloques)
    if (b.docente_id === docenteId || b.asistente_id === docenteId) out.add(b.curso_id);
  return out;
}

/** Fila de public.reemplazantes (columnas reales). */
export interface FilaReemplazo {
  docente_id: string;
  titular_id: string | null;
  colegio_id: string;
  fecha_inicio: string;
  fecha_fin: string;
  asignaturas: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Asignaturas cubiertas por un reemplazo (mismo criterio que c2_rls.c2_asignaturas_reemplazo):
 *   · null, [] o {} → null = toda la carga del titular (incluida la jefatura).
 *   · lista de UUID → solo esas asignaturas (sin jefatura).
 *   · cualquier otro formato → [] = nada (se cierra por seguridad).
 */
export function asignaturasReemplazo(valor: unknown): string[] | null {
  if (valor === null || valor === undefined) return null;
  if (Array.isArray(valor)) {
    if (valor.length === 0) return null;
    if (valor.every((e) => typeof e === "string" && UUID.test(e)))
      return [...new Set((valor as string[]).map((e) => e.toLowerCase()))];
    return [];
  }
  if (typeof valor === "object" && Object.keys(valor as object).length === 0) return null;
  return [];
}

/** Fecha de hoy en Chile (AAAA-MM-DD), igual que (now() at time zone 'America/Santiago')::date. */
export function fechaChile(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/**
 * Reemplazos vigentes del docente en el colegio activo: período inclusivo según la fecha de Chile,
 * mismo colegio, con titular y titular distinto del propio docente. (Que el titular pertenezca al
 * mismo colegio lo comprueba RLS: si no, la base de datos no entrega sus bloques ni cursos.)
 */
export function reemplazosVigentes<T extends FilaReemplazo>(
  docenteId: string | null | undefined,
  colegioId: string | null | undefined,
  reemplazos: T[],
  hoy: string,
): T[] {
  if (!docenteId || !colegioId) return [];
  return reemplazos.filter(
    (r) =>
      r.docente_id === docenteId &&
      r.colegio_id === colegioId &&
      !!r.titular_id &&
      r.titular_id !== docenteId &&
      r.fecha_inicio <= hoy &&
      hoy <= r.fecha_fin,
  );
}

/**
 * Cursos que da un reemplazo vigente: bloques del titular (como titular o asistente), filtrados
 * por asignatura si el reemplazo las indica, y su jefatura solo cuando cubre toda la carga.
 * Recibe reemplazos ya filtrados con reemplazosVigentes().
 */
export function cursosReemplazo(
  vigentes: FilaReemplazo[],
  cursos: CursoJefe[],
  bloques: BloqueCurso[],
): Set<string> {
  const out = new Set<string>();
  for (const r of vigentes) {
    const titular = r.titular_id;
    if (!titular) continue;
    const asig = asignaturasReemplazo(r.asignaturas);
    for (const b of bloques) {
      if (b.docente_id !== titular && b.asistente_id !== titular) continue;
      if (asig === null || (!!b.asignatura_id && asig.includes(b.asignatura_id.toLowerCase())))
        out.add(b.curso_id);
    }
    if (asig === null) for (const c of cursos) if (c.prof_jefe_id === titular) out.add(c.id);
  }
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
