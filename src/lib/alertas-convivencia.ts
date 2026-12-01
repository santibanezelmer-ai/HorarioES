// Alertas de convivencia de la campana de notificaciones: riesgo y riesgo crítico de asistencia,
// atrasos reiterados y retiros frecuentes.
//
// Fuente principal: la función SQL public.resumen_alertas_convivencia (migración
// 20261202120000), que agrega en la base de datos y devuelve cuatro conteos. Así se evita el límite
// de filas de PostgREST (max_rows, 1.000 por defecto), que truncaba las consultas de 30 días sin
// orden ni aviso. La función es SECURITY INVOKER: RLS sigue aplicando y no se mezclan colegios.
//
// Mientras la migración no esté aplicada (o si la llamada falla) se usa el cálculo anterior en el
// navegador, con exactamente las mismas reglas: `contarAlertasConvivencia` es ese mismo código,
// extraído sin cambios, y sirve también como referencia en las pruebas de equivalencia.
import { supabase } from "@/integrations/supabase/client";

export interface UmbralesAlertas {
  asistencia_min_pct: number;
  riesgo_critico_pct: number;
  atrasos_alerta: number;
  retiros_alerta: number;
}

export interface ResumenAlertas {
  estudiantesEnRiesgo: number;
  estudiantesCriticos: number;
  atrasosReiterados: number;
  retirosFrecuentes: number;
}

/** Mínimo de registros de asistencia para evaluar a un estudiante (regla vigente). */
export const MIN_REGISTROS_ASISTENCIA = 5;

/**
 * Cálculo de referencia (el mismo que tenía use-notificaciones.ts). Solo «presente» cuenta como
 * asistencia en estas alertas; el dashboard usa presente + atrasado (diferencia documentada).
 */
export function contarAlertasConvivencia(
  asistencias: ReadonlyArray<{ alumno_id: string; estado: string }>,
  atrasos: ReadonlyArray<{ alumno_id: string }>,
  retiros: ReadonlyArray<{ alumno_id: string }>,
  u: UmbralesAlertas,
): ResumenAlertas {
  const byAlum = new Map<string, { t: number; p: number }>();
  for (const r of asistencias) {
    const cur = byAlum.get(r.alumno_id) ?? { t: 0, p: 0 };
    cur.t++;
    if (r.estado === "presente") cur.p++;
    byAlum.set(r.alumno_id, cur);
  }
  const evaluados = Array.from(byAlum.values()).filter((v) => v.t >= MIN_REGISTROS_ASISTENCIA);
  const estudiantesEnRiesgo = evaluados.filter(
    (v) => (v.p / v.t) * 100 < u.asistencia_min_pct,
  ).length;
  const estudiantesCriticos = evaluados.filter(
    (v) => (v.p / v.t) * 100 < u.riesgo_critico_pct,
  ).length;

  const byAtr = new Map<string, number>();
  for (const r of atrasos) byAtr.set(r.alumno_id, (byAtr.get(r.alumno_id) ?? 0) + 1);
  const atrasosReiterados = Array.from(byAtr.values()).filter((n) => n >= u.atrasos_alerta).length;

  const byRet = new Map<string, number>();
  for (const r of retiros) byRet.set(r.alumno_id, (byRet.get(r.alumno_id) ?? 0) + 1);
  const retirosFrecuentes = Array.from(byRet.values()).filter((n) => n >= u.retiros_alerta).length;

  return { estudiantesEnRiesgo, estudiantesCriticos, atrasosReiterados, retirosFrecuentes };
}

interface FilaResumen {
  estudiantes_en_riesgo: number;
  estudiantes_criticos: number;
  atrasos_reiterados: number;
  retiros_frecuentes: number;
}

/** Llamada RPC (la función aún no figura en los tipos generados: se tipa aquí). */
type RpcResumen = (
  fn: "resumen_alertas_convivencia",
  args: Record<string, unknown>,
) => PromiseLike<{
  data: FilaResumen[] | FilaResumen | null;
  error: { code?: string; message?: string } | null;
}>;

/** Cálculo anterior en el navegador (respaldo mientras la migración no esté aplicada). */
async function resumenEnNavegador(
  colegioId: string,
  desde: string,
  u: UmbralesAlertas,
): Promise<ResumenAlertas> {
  const [asisAll, atr, ret] = await Promise.all([
    supabase
      .from("asistencias")
      .select("alumno_id,estado")
      .eq("colegio_id", colegioId)
      .gte("fecha", desde),
    supabase.from("atrasos").select("alumno_id").eq("colegio_id", colegioId).gte("fecha", desde),
    supabase.from("retiros").select("alumno_id").eq("colegio_id", colegioId).gte("fecha", desde),
  ]);
  return contarAlertasConvivencia(asisAll.data ?? [], atr.data ?? [], ret.data ?? [], u);
}

let avisoRespaldo = false;

/** Resumen de alertas del colegio desde `desde` (YYYY-MM-DD), agregado en la base de datos. */
export async function obtenerResumenAlertas(
  colegioId: string,
  desde: string,
  u: UmbralesAlertas,
): Promise<ResumenAlertas> {
  const rpc = supabase.rpc.bind(supabase) as unknown as RpcResumen;
  const { data, error } = await rpc("resumen_alertas_convivencia", {
    p_colegio_id: colegioId,
    p_desde: desde,
    p_min_pct: u.asistencia_min_pct,
    p_critico_pct: u.riesgo_critico_pct,
    p_atrasos_alerta: u.atrasos_alerta,
    p_retiros_alerta: u.retiros_alerta,
    p_min_registros: MIN_REGISTROS_ASISTENCIA,
  });
  const fila = Array.isArray(data) ? data[0] : data;
  if (error || !fila) {
    if (!avisoRespaldo) {
      avisoRespaldo = true;
      console.warn(
        "[alertas] resumen_alertas_convivencia no disponible; se usa el cálculo en el navegador (limitado a max_rows).",
        error?.code ?? "",
      );
    }
    return resumenEnNavegador(colegioId, desde, u);
  }
  return {
    estudiantesEnRiesgo: Number(fila.estudiantes_en_riesgo) || 0,
    estudiantesCriticos: Number(fila.estudiantes_criticos) || 0,
    atrasosReiterados: Number(fila.atrasos_reiterados) || 0,
    retirosFrecuentes: Number(fila.retiros_frecuentes) || 0,
  };
}
