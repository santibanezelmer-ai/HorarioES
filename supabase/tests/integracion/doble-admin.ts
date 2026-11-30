// Doble de "@/lib/supabase-admin-estricto.server" para las pruebas de integración: conserva la
// clase de error y el registro reales y entrega el adaptador de PostgreSQL local como cliente.
import {
  ConfiguracionServidorError,
  errorDeConfiguracion,
  type AdminEstricto,
} from "../../../src/lib/supabase-admin-estricto.server";

export { ConfiguracionServidorError, errorDeConfiguracion, type AdminEstricto };
export const doble: {
  admin: unknown;
  motivo: null | ConstructorParameters<typeof ConfiguracionServidorError>[0];
} = { admin: null, motivo: null };
export function getSupabaseAdminEstricto(): AdminEstricto {
  if (doble.motivo) throw new ConfiguracionServidorError(doble.motivo);
  return doble.admin as AdminEstricto;
}
