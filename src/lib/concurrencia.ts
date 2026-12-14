/**
 * Ejecuta `tarea` sobre cada elemento con a lo sumo `limite` solicitudes simultáneas.
 * Evita tanto la cadena secuencial (lenta) como disparar cientos de solicitudes a la vez.
 * Se detiene al primer error (las tareas ya iniciadas terminan) y lo propaga.
 */
export async function enParalelo<T, R>(
  items: readonly T[],
  limite: number,
  tarea: (item: T, indice: number) => Promise<R>,
): Promise<R[]> {
  const resultados = new Array<R>(items.length);
  let siguiente = 0;
  let fallo: unknown = null;
  const trabajador = async () => {
    while (fallo === null && siguiente < items.length) {
      const i = siguiente++;
      try {
        resultados[i] = await tarea(items[i], i);
      } catch (e) {
        if (fallo === null) fallo = e ?? new Error("Error en tarea concurrente");
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limite, items.length)) }, trabajador),
  );
  if (fallo !== null) throw fallo;
  return resultados;
}
