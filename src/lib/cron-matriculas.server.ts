// Autenticación, exclusión mutua y registro del cron de matrículas (v7, R2).
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
  type AdminEstricto,
} from "@/lib/supabase-admin-estricto.server";
import { ejecutarMantenimiento, resultadoVacio } from "@/lib/mantenimiento-matriculas.server";

/** Presupuesto de trabajo: inferior a la duración máxima de la función en Vercel (V27). */
export const PRESUPUESTO_MS = 45_000;

const sinCache = { "cache-control": "no-store" };

/** Compara en tiempo constante. Se comparan hashes para no depender de la longitud. */
export function autorizacionValida(cabecera: string | null, secreto: string): boolean {
  const a = createHash("sha256")
    .update(cabecera ?? "")
    .digest();
  const b = createHash("sha256").update(`Bearer ${secreto}`).digest();
  return timingSafeEqual(a, b) && cabecera !== null;
}

export async function ejecutarCronMatriculas(
  request: Request,
  entorno: NodeJS.ProcessEnv = process.env,
  obtenerAdmin: () => AdminEstricto = getSupabaseAdminEstricto,
): Promise<Response> {
  const secreto = entorno.CRON_SECRET;
  if (!secreto || secreto.length < 32) {
    console.error("[config]", "falta_cron_secret");
    return new Response(null, { status: 503, headers: sinCache });
  }
  if (!autorizacionValida(request.headers.get("authorization"), secreto)) {
    return new Response(null, { status: 401, headers: sinCache });
  }
  if (entorno.VERCEL_ENV !== "production") {
    return new Response(null, { status: 404, headers: sinCache });
  }

  let admin: AdminEstricto;
  try {
    admin = obtenerAdmin();
  } catch (e) {
    errorDeConfiguracion(e); // registra solo el código de motivo
    return new Response(null, { status: 503, headers: sinCache });
  }

  const ejecucion = randomUUID();
  const inicio = Date.now();
  const { data: tomado, error: iErr } = await admin.rpc("iniciar_cron", {
    p_nombre: "matriculas",
    p_ejecucion: ejecucion,
    p_ttl: "10 minutes",
  });
  if (iErr) {
    console.error("[cron-matriculas]", "iniciar_cron");
    return new Response(null, { status: 503, headers: sinCache });
  }
  if (tomado !== true) {
    // Exclusión mutua: otra ejecución tiene el arrendamiento vigente.
    return Response.json({ omitido: "otra_ejecucion_en_curso" }, { headers: sinCache });
  }

  let r = resultadoVacio();
  try {
    r = await ejecutarMantenimiento(admin, inicio + PRESUPUESTO_MS);
  } catch {
    r.errores.push("excepcion");
  } finally {
    const resultado = { ...r, duracion_ms: Date.now() - inicio };
    const { error: tErr } = await admin.rpc("terminar_cron", {
      p_nombre: "matriculas",
      p_ejecucion: ejecucion,
      p_resultado: resultado,
    });
    if (tErr) r.errores.push("terminar_cron");
    // Solo conteos y códigos: sin rutas, nombres, RUT ni datos personales.
    console.log("[cron-matriculas]", JSON.stringify(resultado));
  }
  return Response.json({ ...r, duracion_ms: Date.now() - inicio }, { headers: sinCache });
}
