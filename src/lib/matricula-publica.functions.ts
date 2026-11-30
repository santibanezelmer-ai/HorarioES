// Funciones de servidor del portal público de matrícula (v7, R2). Sin sesión.
// Zod .strict(): ningún id de colegio, matrícula, ruta ni rol viaja desde el navegador.
// Las cabeceras (IP del visitante en Vercel) se leen en el servidor, nunca del cuerpo.
import { createServerFn } from "@tanstack/react-start";
import {
  EntradaConfirmacion,
  EntradaEnvio,
  EntradaSeguimiento,
} from "@/lib/matricula-publica.shared";

export const enviarPostulacion = createServerFn({ method: "POST" })
  .inputValidator((input) => EntradaEnvio.parse(input))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { enviarPostulacionImpl } = await import("@/lib/matricula-publica.server");
    const { errorParaCliente } = await import("@/lib/errores-servidor.server");
    try {
      return await enviarPostulacionImpl(getRequest().headers, data);
    } catch (e) {
      throw errorParaCliente(e); // sin SEGUIMIENTO_SALT o configuración inválida: HTTP 503
    }
  });

export const confirmarDocumentosPostulacion = createServerFn({ method: "POST" })
  .inputValidator((input) => EntradaConfirmacion.parse(input))
  .handler(async ({ data }) => {
    const { confirmarDocumentosPostulacionImpl } = await import("@/lib/matricula-publica.server");
    const { errorParaCliente } = await import("@/lib/errores-servidor.server");
    try {
      return await confirmarDocumentosPostulacionImpl(data.slug, data.ticket);
    } catch (e) {
      throw errorParaCliente(e);
    }
  });

export const consultarSeguimientoPostulacion = createServerFn({ method: "POST" })
  .inputValidator((input) => EntradaSeguimiento.parse(input))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { consultarSeguimientoImpl } = await import("@/lib/matricula-publica.server");
    const { errorParaCliente } = await import("@/lib/errores-servidor.server");
    try {
      return await consultarSeguimientoImpl(getRequest().headers, data.slug, data.codigo, data.rut);
    } catch (e) {
      throw errorParaCliente(e); // sin SEGUIMIENTO_SALT: HTTP 503
    }
  });
