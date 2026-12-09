// Orden de estudiantes para selectores que muestran varios cursos a la vez.

interface AlumnoOrdenable {
  curso_id: string | null;
  numero_lista?: number | null;
  apellidos: string;
  nombres: string;
}

/**
 * Agrupa por curso (en el mismo orden de la lista de cursos recibida) y, dentro de cada curso,
 * ordena por número de lista (los que no tienen número van al final) y luego por apellido y nombre.
 * Los estudiantes sin curso, o de un curso que no está en la lista, quedan al final.
 */
export function ordenarPorCursoYLista<T extends AlumnoOrdenable>(
  alumnos: readonly T[],
  cursosOrdenados: readonly { id: string }[],
): T[] {
  const posicion = new Map(cursosOrdenados.map((c, i) => [c.id, i]));
  const sinPosicion = Number.MAX_SAFE_INTEGER;
  const lugarCurso = (a: T) =>
    a.curso_id != null ? (posicion.get(a.curso_id) ?? sinPosicion) : sinPosicion;
  return [...alumnos].sort((a, b) => {
    const porCurso = lugarCurso(a) - lugarCurso(b);
    if (porCurso !== 0) return porCurso;
    const porNumero = (a.numero_lista ?? sinPosicion) - (b.numero_lista ?? sinPosicion);
    if (porNumero !== 0) return porNumero;
    return `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, "es", {
      sensitivity: "base",
    });
  });
}
