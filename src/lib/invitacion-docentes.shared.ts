// «Invitar docentes»: reglas compartidas entre el servidor, la página del enlace y las pruebas.

/** Días de vigencia que puede elegir el administrador. */
export const DIAS_VIGENCIA = [1, 3, 7, 14, 30] as const;
export const DIAS_VIGENCIA_POR_DEFECTO = 7;

/** Token de 64 caracteres hexadecimales (256 bits aleatorios). */
export const TOKEN_ENLACE_RE = /^[0-9a-f]{64}$/;

export function generarTokenEnlace(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export type EstadoEnlace = "vigente" | "vencido" | "revocado";

export function estadoEnlace(
  e: { expires_at: string; revoked_at: string | null },
  ahora: Date = new Date(),
): EstadoEnlace {
  if (e.revoked_at) return "revocado";
  if (new Date(e.expires_at).getTime() <= ahora.getTime()) return "vencido";
  return "vigente";
}

export function vencimientoEnlace(dias: number, ahora: Date = new Date()): string {
  if (!DIAS_VIGENCIA.includes(dias as (typeof DIAS_VIGENCIA)[number])) {
    throw new Error("Vigencia no válida.");
  }
  return new Date(ahora.getTime() + dias * 24 * 60 * 60 * 1000).toISOString();
}

export function urlEnlaceDocentes(origen: string, token: string): string {
  return `${origen.replace(/\/+$/, "")}/unirse/${token}`;
}

export function mensajeCompartir(colegio: string, url: string, vence: string): string {
  const fecha = new Date(vence).toLocaleDateString("es-CL", { day: "numeric", month: "long" });
  return (
    `Hola, te invito a unirte a ${colegio} en HorarioES como docente. ` +
    `Abre este enlace, regístrate o inicia sesión y acepta la invitación (vence el ${fecha}):\n${url}`
  );
}
