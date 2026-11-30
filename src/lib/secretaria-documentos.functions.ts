import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MIMES_PERMITIDOS, TAMANO_MAXIMO_DOCUMENTO } from "@/lib/matricula-documentos.shared";

const Mime = z.enum(MIMES_PERMITIDOS);

export const incorporarDocumentoSecretaria = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        accessToken: z.string().min(1),
        matriculaId: z.string().uuid(),
        tipo: z.enum(["nacimiento", "notas", "salud", "otro"]),
        mime: Mime,
        tamano: z.number().int().min(1).max(TAMANO_MAXIMO_DOCUMENTO),
        nombre: z.string().trim().min(1).max(150),
        sensible: z.boolean(),
      })
      .strict() // sin userId, colegioId, ruta ni ticket del cliente
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { incorporarDocumentoSecretariaImpl, SecretariaNoAutorizada } =
      await import("@/lib/secretaria-documentos.server");
    const { errorParaCliente } = await import("@/lib/errores-servidor.server");
    try {
      const { accessToken, ...solicitud } = data;
      return await incorporarDocumentoSecretariaImpl(accessToken, solicitud);
    } catch (e) {
      throw errorParaCliente(e, [SecretariaNoAutorizada]); // configuración o salt: HTTP 503
    }
  });

export const confirmarDocumentoSecretaria = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        accessToken: z.string().min(1),
        ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { confirmarDocumentoSecretariaImpl, SecretariaNoAutorizada } =
      await import("@/lib/secretaria-documentos.server");
    const { errorParaCliente } = await import("@/lib/errores-servidor.server");
    try {
      return await confirmarDocumentoSecretariaImpl(data.accessToken, data.ticket);
    } catch (e) {
      throw errorParaCliente(e, [SecretariaNoAutorizada]);
    }
  });
