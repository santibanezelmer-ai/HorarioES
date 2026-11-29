// Estado del portal público de matrícula (modo mantenimiento, B1 / D13).
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
} from "@/lib/supabase-admin-estricto.server";

export interface EstadoPortal {
  modo: "activo" | "mantenimiento";
  mensaje: string | null;
  /**
   * Si el formulario puede adjuntar documentos con la subida antigua (anónima, bucket público).
   * Pasa a false en cuanto M1b deja privado el bucket y quita la subida anónima, sin desplegar
   * nada más: el formulario oculta la subida y deriva los documentos a Secretaría hasta R2.
   * null: no se pudo determinar.
   */
  documentosEnLinea: boolean | null;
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
  // bucket_matriculas_privado (M1a): true cuando el bucket ya es privado (M1b aplicada).
  const { data: privado, error: bErr } = await admin.rpc("bucket_matriculas_privado");
  const documentosEnLinea = bErr || typeof privado !== "boolean" ? null : !privado;
  if (!data) return { modo: "mantenimiento", mensaje: null, documentosEnLinea }; // sin fila: falla cerrado
  return {
    modo: data.modo === "activo" ? "activo" : "mantenimiento",
    mensaje: typeof data.mensaje === "string" ? data.mensaje : null,
    documentosEnLinea,
  };
}
