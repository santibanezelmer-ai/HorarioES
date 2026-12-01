// Consultas que varias pantallas piden al mismo tiempo (dashboard y notificaciones). Se resuelven
// una sola vez por colegio a través de la caché de React Query: si dos pantallas las piden a la vez
// se comparte la misma solicitud en curso. Las claves incluyen el colegio (y la fecha), y la caché
// se vacía al cambiar de usuario, así que nunca se mezclan datos de distintos colegios o usuarios.
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { withRetry } from "@/lib/db-retry";

type Resultado<T> = { data: T | null; error: unknown };
const VIGENCIA_MS = 30_000; // igual que el staleTime por defecto de la aplicación

async function compartida<T>(
  qc: QueryClient,
  queryKey: readonly unknown[],
  consulta: () => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<Resultado<T>> {
  try {
    const data = await qc.fetchQuery({
      queryKey,
      staleTime: VIGENCIA_MS,
      queryFn: async () => {
        const r = await withRetry(consulta);
        if (r.error) throw r.error; // los errores no se guardan en caché
        return r.data;
      },
    });
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

/** Docentes del colegio (id y nombre). */
export function docentesNombres(qc: QueryClient, colegioId: string) {
  return compartida<{ id: string; nombre: string }[]>(
    qc,
    ["compartida", "docentes-nombres", colegioId],
    () => supabase.from("docentes").select("id, nombre").eq("colegio_id", colegioId),
  );
}

/** Registros de asistencia del día (solo curso_id), para saber qué cursos ya registraron. */
export function asistenciaHoyCursos(qc: QueryClient, colegioId: string, hoy: string) {
  return compartida<{ curso_id: string }[]>(
    qc,
    ["compartida", "asistencia-hoy-cursos", colegioId, hoy],
    () =>
      supabase.from("asistencias").select("curso_id").eq("colegio_id", colegioId).eq("fecha", hoy),
  );
}
