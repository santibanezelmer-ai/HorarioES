// Claves de límite de intentos (v7). HMAC-SHA256 con SEGUIMIENTO_SALT y separación de dominio.
// Nunca se guarda ni se registra el valor en claro. Sin SEGUIMIENTO_SALT, falla cerrado.
import { createHmac } from "node:crypto";
import { ConfiguracionServidorError } from "@/lib/supabase-admin-estricto.server";

function salt(): string {
  const s = process.env.SEGUIMIENTO_SALT;
  if (!s || s.length < 32) throw new ConfiguracionServidorError("falta_salt");
  return s;
}

function hmac(dominio: string, valor: string): string {
  return createHmac("sha256", salt()).update(`${dominio}|${valor}`).digest("hex");
}

/** Clave del límite de subidas de secretaría por usuario (30 por hora, SQL). */
export const claveSec = (userId: string) => "sec:" + hmac("sec", userId);
