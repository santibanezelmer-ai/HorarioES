// Diagnóstico de configuración (v7). Solo superadmin. Devuelve únicamente booleanos:
// nunca valores, prefijos, longitudes ni hashes de variables.
import { createClient } from "@supabase/supabase-js";
import {
  ConfiguracionServidorError,
  getSupabaseAdminEstricto,
  validarConfiguracionAdmin,
} from "@/lib/supabase-admin-estricto.server";

// Para autenticar al superadmin se usa el mismo mecanismo que el resto de la aplicación
// (clave publicable + token del usuario), de modo que el diagnóstico funcione incluso
// cuando la configuración de la clave de servicio es la que falla.
function clientePublico(accessToken: string) {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    "https://sxadthmnijgitmxpdjbu.supabase.co";
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "sb_publishable_MDd9pxsQKfVCB0j2nUcFtQ_2V7QYOo-";
  return createClient(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

async function exigirSuperadmin(accessToken: string): Promise<void> {
  const c = clientePublico(accessToken);
  const { data: claims, error } = await c.auth.getClaims(accessToken);
  const uid = claims?.claims?.sub;
  if (error || !uid) throw new Error("No autorizado");
  const { data: rol } = await c
    .from("user_roles")
    .select("id")
    .eq("user_id", uid)
    .eq("role", "superadmin")
    .is("colegio_id", null)
    .maybeSingle();
  if (!rol) throw new Error("No autorizado");
}

export interface DiagnosticoConfiguracion {
  entorno: string;
  supabase_url_definida: boolean;
  project_ref_definido: boolean;
  url_coincide_con_ref: boolean;
  clave_servicio_definida: boolean;
  clave_no_publicable: boolean;
  configuracion_estricta_valida: boolean;
  motivo_configuracion: string | null;
  clave_aceptada_por_proyecto: boolean;
  salt_configurado: boolean;
  cron_secret_configurado: boolean;
  esquema_fase1a: boolean;
  bucket_matriculas_privado: boolean;
}

export async function diagnosticoConfiguracionImpl(
  accessToken: string,
): Promise<DiagnosticoConfiguracion> {
  await exigirSuperadmin(accessToken);

  const url = process.env.SUPABASE_URL;
  const ref = process.env.SUPABASE_PROJECT_REF;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let host = "";
  try {
    host = url ? new URL(url).hostname : "";
  } catch {
    host = "";
  }

  const r: DiagnosticoConfiguracion = {
    entorno: process.env.VERCEL_ENV ?? "desconocido",
    supabase_url_definida: !!url,
    project_ref_definido: !!ref,
    url_coincide_con_ref: !!ref && host === `${ref}.supabase.co`,
    clave_servicio_definida: !!key,
    clave_no_publicable:
      !!key &&
      !key.startsWith("sb_publishable_") &&
      key !== process.env.SUPABASE_PUBLISHABLE_KEY &&
      key !== process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    configuracion_estricta_valida: false,
    motivo_configuracion: null,
    clave_aceptada_por_proyecto: false,
    salt_configurado: (process.env.SEGUIMIENTO_SALT ?? "").length >= 32,
    cron_secret_configurado: (process.env.CRON_SECRET ?? "").length >= 32,
    esquema_fase1a: false,
    bucket_matriculas_privado: false,
  };

  try {
    validarConfiguracionAdmin();
    r.configuracion_estricta_valida = true;
  } catch (e) {
    r.motivo_configuracion = e instanceof ConfiguracionServidorError ? e.motivo : "desconocido";
    return r;
  }

  const admin = getSupabaseAdminEstricto();
  // Solo una clave de servicio del MISMO proyecto puede listar usuarios.
  const lu = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  r.clave_aceptada_por_proyecto = !lu.error;

  const esquema = await admin.from("portal_matricula_control").select("id").limit(1);
  r.esquema_fase1a = !esquema.error;

  const b = await admin.rpc("bucket_matriculas_privado");
  r.bucket_matriculas_privado = !b.error && b.data === true;
  return r;
}
