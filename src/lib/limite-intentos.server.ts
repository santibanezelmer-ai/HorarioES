// Claves de límite de intentos (v7). HMAC-SHA256 con SEGUIMIENTO_SALT y separación de dominio:
// la misma IP produce claves distintas para seguimiento (ip:) y envío (env:).
// Nunca se guarda ni se registra la IP, el RUT ni el usuario en claro. Sin SEGUIMIENTO_SALT
// (o con menos de 32 caracteres), falla cerrado con ConfiguracionServidorError("falta_salt").
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { ConfiguracionServidorError } from "@/lib/supabase-admin-estricto.server";

function salt(): string {
  const s = process.env.SEGUIMIENTO_SALT;
  if (!s || s.length < 32) throw new ConfiguracionServidorError("falta_salt");
  return s;
}

/** Comprueba la configuración del salt sin calcular nada (para fallar antes de tocar la base). */
export function exigirSalt(): void {
  salt();
}

function hmac(dominio: string, valor: string): string {
  return createHmac("sha256", salt()).update(`${dominio}|${valor}`).digest("hex");
}

/** IPv6 agrupada por prefijo /64: rotar direcciones de una misma conexión no evade el límite. */
export function prefijo64(ip: string): string {
  let grupos: string[];
  if (ip.includes("::")) {
    const [izq, der] = ip.split("::");
    const a = izq ? izq.split(":") : [];
    const b = der ? der.split(":") : [];
    grupos = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  } else {
    grupos = ip.split(":");
  }
  return (
    grupos
      .slice(0, 4)
      .map((g) => (g || "0").toLowerCase().replace(/^0+(?=.)/, ""))
      .join(":") + "::/64"
  );
}

/**
 * IP del visitante. Solo se confía en las cabeceras dentro de Vercel (VERCEL === "1"), donde la
 * red de Vercel las fija y reemplaza las que envía el cliente. Se prefiere x-real-ip; si falta,
 * el primer elemento de x-forwarded-for. Si no hay una IP válida, se usa el grupo "desconocido",
 * que comparte un único cupo: nunca se omite el límite.
 */
export function ipCliente(headers: Headers): string {
  if (process.env.VERCEL !== "1") return "local";
  const candidata =
    headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const v = isIP(candidata);
  if (v === 4) return candidata;
  if (v === 6) {
    // IPv4 mapeada en IPv6 (::ffff:1.2.3.4) se trata como IPv4
    const m = candidata.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
    return m ? m[1] : prefijo64(candidata);
  }
  return "desconocido";
}

/** Seguimiento: intentos por cliente. */
export const claveIp = (h: Headers) => "ip:" + hmac("ip", ipCliente(h));
/** Envío de postulaciones: por cliente, en un dominio separado del seguimiento. */
export const claveEnvio = (h: Headers) => "env:" + hmac("env", ipCliente(h));
/** Seguimiento: intentos por RUT y colegio (rutNormalizado: cuerpo + DV, sin puntos ni guion). */
export const claveRut = (slug: string, rutNormalizado: string) =>
  "rut:" + hmac("rut", `${slug.trim().toLowerCase()}|${rutNormalizado}`);
/** Límite de subidas de secretaría por usuario (30 por hora, SQL). */
export const claveSec = (userId: string) => "sec:" + hmac("sec", userId);
