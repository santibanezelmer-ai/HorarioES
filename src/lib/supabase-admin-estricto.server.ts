// Cliente administrador ESTRICTO para las funciones de Matrícula pública segura (v7).
// A diferencia de src/integrations/supabase/client.server.ts, no tiene valores por defecto
// ni respaldo a la clave publicable: si la configuración no es válida, lanza
// ConfiguracionServidorError y la función responde 503 sin ejecutar ninguna consulta.
// Nunca registra la clave, su prefijo, su longitud ni la URL.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type MotivoConfiguracion =
  | "falta_url"
  | "falta_service_role"
  | "falta_project_ref"
  | "falta_salt"
  | "falta_cron_secret"
  | "clave_publicable"
  | "proyecto_distinto"
  | "rol_incorrecto"
  | "url_invalida";

export class ConfiguracionServidorError extends Error {
  constructor(public readonly motivo: MotivoConfiguracion) {
    super("Servicio temporalmente no disponible");
    this.name = "ConfiguracionServidorError";
  }
}

// Las tablas y funciones nuevas aún no están en los tipos generados; se usa un cliente sin tipar.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminEstricto = SupabaseClient<any, "public", any>;

let cliente: AdminEstricto | null = null;

function decodificarPayloadJwt(token: string): Record<string, unknown> | null {
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function validarConfiguracionAdmin(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!url) throw new ConfiguracionServidorError("falta_url");
  if (!key) throw new ConfiguracionServidorError("falta_service_role");
  if (!ref) throw new ConfiguracionServidorError("falta_project_ref");

  const publicables = [
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ];
  if (key.startsWith("sb_publishable_") || publicables.includes(key)) {
    throw new ConfiguracionServidorError("clave_publicable");
  }

  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new ConfiguracionServidorError("url_invalida");
  }
  if (host !== `${ref}.supabase.co`) throw new ConfiguracionServidorError("proyecto_distinto");

  // Claves antiguas en formato JWT: rol y proyecto (sin verificar firma; Supabase la verifica).
  const payload = decodificarPayloadJwt(key);
  if (payload) {
    if (payload.role !== "service_role") throw new ConfiguracionServidorError("rol_incorrecto");
    if (typeof payload.ref === "string" && payload.ref !== ref) {
      throw new ConfiguracionServidorError("proyecto_distinto");
    }
  }
  return { url, key };
}

export function getSupabaseAdminEstricto(): AdminEstricto {
  if (cliente) return cliente;
  const { url, key } = validarConfiguracionAdmin();
  cliente = createClient(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  }) as AdminEstricto;
  return cliente;
}

/** Registra solo el código de motivo y devuelve un error genérico para el cliente. */
export function errorDeConfiguracion(e: unknown): Error {
  if (e instanceof ConfiguracionServidorError) {
    console.error("[config]", e.motivo);
    return new Error("Servicio temporalmente no disponible");
  }
  return e instanceof Error ? e : new Error("Servicio temporalmente no disponible");
}
