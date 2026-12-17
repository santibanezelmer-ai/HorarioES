// Recuperación de contraseña con Supabase Auth (resetPasswordForEmail + enlace de un solo uso).
// La aplicación no guarda tokens de recuperación: supabase-js procesa el enlace y administra la
// sesión como cualquier otra. Aquí solo hay reglas puras, comprobables sin navegador.

export const LARGO_MINIMO_CLAVE = 8;

/** Portal al que se vuelve después de cambiar la contraseña. */
export type PortalAcceso = "funcionarios" | "apoderados";

export function destinoTrasRecuperacion(portal: PortalAcceso): "/login" | "/apoderados/login" {
  return portal === "apoderados" ? "/apoderados/login" : "/login";
}

/**
 * URL de retorno que se envía a Supabase. Es la misma para funcionarios y apoderados (la que el
 * portal de apoderados ya usaba), para no depender de que la lista de Redirect URLs de Supabase
 * acepte variantes con parámetros. El portal de destino se decide en el callback según los roles.
 */
export function urlRetornoRecuperacion(origen: string): string {
  return `${origen}/restablecer-clave`;
}

/** Lee el portal desde la URL del enlace (?portal=apoderados); por defecto, funcionarios. */
export function portalDesdeBusqueda(busqueda: string): PortalAcceso {
  return new URLSearchParams(busqueda).get("portal") === "apoderados"
    ? "apoderados"
    : "funcionarios";
}

/** Métodos de autenticación (amr) del token de acceso. No valida la firma: solo decide qué mostrar. */
function metodosDeAutenticacion(accessToken: string | null | undefined): string[] {
  if (!accessToken) return [];
  try {
    const partes = accessToken.split(".");
    if (partes.length !== 3) return [];
    const base64 = partes[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = atob(padded);
    const amr = (JSON.parse(json) as { amr?: Array<{ method?: string } | string> }).amr ?? [];
    return amr.map((m) => (typeof m === "string" ? m : (m.method ?? ""))).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * ¿La sesión actual viene de un enlace de recuperación? Se acepta el evento PASSWORD_RECOVERY de
 * Supabase (en memoria) o el método «recovery» en el token (sigue siendo válido si se recarga la
 * página). Una sesión normal no habilita el formulario: updateUser solo actúa sobre la cuenta de la
 * sesión, pero el cambio de clave por esta vía exige haber abierto el enlace del correo.
 */
export function esSesionDeRecuperacion(
  eventoRecuperacion: boolean,
  accessToken: string | null | undefined,
): boolean {
  return eventoRecuperacion || metodosDeAutenticacion(accessToken).includes("recovery");
}

/** Error que Supabase devuelve en la URL cuando el enlace expiró o ya se usó. */
export function errorDelEnlace(hash: string, busqueda: string): "expirado" | "invalido" | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(busqueda);
  const codigo = p.get("error_code") ?? q.get("error_code");
  const error = p.get("error") ?? q.get("error");
  if (!codigo && !error) return null;
  return codigo === "otp_expired" ? "expirado" : "invalido";
}

export interface ParametrosRecuperacionUrl {
  tokenHash: string | null;
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tipo: string | null;
  esRecuperacionEnUrl: boolean;
  tieneCredencialesEnUrl: boolean;
}

/**
 * Extrae parámetros de recuperación de contraseña tanto del hash (#access_token=...&type=recovery)
 * como de la query (?token_hash=...&type=recovery o ?code=...).
 */
export function extraerParametrosRecuperacion(
  hash: string,
  busqueda: string,
): ParametrosRecuperacionUrl {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(busqueda);
  const tokenHash = q.get("token_hash") ?? p.get("token_hash");
  const code = q.get("code");
  const accessToken = p.get("access_token");
  const refreshToken = p.get("refresh_token");
  const tipo = p.get("type") ?? q.get("type");
  const esRecuperacionEnUrl = tipo === "recovery";
  const tieneCredencialesEnUrl = Boolean(tokenHash || code || (accessToken && refreshToken));
  return {
    tokenHash,
    code,
    accessToken,
    refreshToken,
    tipo,
    esRecuperacionEnUrl,
    tieneCredencialesEnUrl,
  };
}

/** Valida la nueva contraseña antes de enviarla. Devuelve un mensaje o null si es válida. */
export function validarNuevaClave(clave: string, confirmacion: string): string | null {
  if (clave.length < LARGO_MINIMO_CLAVE)
    return `La contraseña debe tener al menos ${LARGO_MINIMO_CLAVE} caracteres.`;
  if (clave !== confirmacion) return "Las contraseñas no coinciden.";
  return null;
}

/** Correo con formato razonable (la verificación real la hace Supabase). */
export function correoValido(correo: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim());
}
