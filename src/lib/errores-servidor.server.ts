// Errores de las funciones de servidor de Matrícula pública segura (v7).
// ServicioNoDisponible se responde con HTTP 503 y un mensaje genérico; el motivo concreto
// (falta_salt, falta_url, ...) solo queda en el registro como código, nunca con valores.
import { setResponseStatus } from "@tanstack/react-start/server";
import {
  ConfiguracionServidorError,
  errorDeConfiguracion,
} from "@/lib/supabase-admin-estricto.server";

/** Error con un mensaje pensado para mostrarse al usuario (sin datos internos). */
export class ErrorPublico extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorPublico";
  }
}

export class ServicioNoDisponible extends Error {
  constructor() {
    super("Servicio temporalmente no disponible");
    this.name = "ServicioNoDisponible";
  }
}

/** Ejecuta fn y convierte la falta de configuración (salt incluido) en ServicioNoDisponible. */
export function conConfiguracion<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ConfiguracionServidorError) {
      errorDeConfiguracion(e); // registra solo el código de motivo
      throw new ServicioNoDisponible();
    }
    throw e;
  }
}

/**
 * Para el catch de cada handler: fija 503 si el servicio no está disponible y devuelve un
 * Error con mensaje seguro para el cliente. Otros errores conocidos conservan su mensaje
 * (ya genérico); los desconocidos se reemplazan por el mensaje genérico.
 */
export function errorParaCliente(
  e: unknown,
  conocidos: Array<new (...a: never[]) => Error> = [],
): Error {
  if (e instanceof ServicioNoDisponible || e instanceof ConfiguracionServidorError) {
    if (e instanceof ConfiguracionServidorError) errorDeConfiguracion(e);
    setResponseStatus(503);
    return new Error("Servicio temporalmente no disponible");
  }
  if (e instanceof ErrorPublico || conocidos.some((C) => e instanceof C)) {
    return new Error((e as Error).message);
  }
  return new Error("Servicio temporalmente no disponible");
}
