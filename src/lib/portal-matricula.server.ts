// Estado del portal público de matrícula (modo mantenimiento, B1 / D13).
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
} from "@/lib/supabase-admin-estricto.server";

export interface EstadoPortal {
  modo: "activo" | "mantenimiento";
  mensaje: string | null;
}

/**
 * Lee portal_matricula_control. Lanza error si no se puede leer: cada llamador decide
 * cómo fallar (R1 muestra el formulario antiguo; R2 mostrará mantenimiento).
 */
export async function estadoPortalMatriculaImpl(): Promise<EstadoPortal> {
  let admin;
  try {
    admin = getSupabaseAdminEstricto();
  } catch (e) {
    throw errorDeConfiguracion(e);
  }
  const { data, error } = await admin
    .from("portal_matricula_control")
    .select("modo, mensaje")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error("No fue posible leer el estado del portal");
  if (!data) return { modo: "mantenimiento", mensaje: null }; // sin fila: falla cerrado
  return {
    modo: data.modo === "activo" ? "activo" : "mantenimiento",
    mensaje: typeof data.mensaje === "string" ? data.mensaje : null,
  };
}
