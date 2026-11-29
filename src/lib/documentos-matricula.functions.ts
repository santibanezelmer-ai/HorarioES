import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const obtenerUrlDocumentoMatricula = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({ accessToken: z.string().min(1), documentoId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { obtenerUrlDocumentoImpl, NoAutorizado, DocumentoNoDisponible } =
      await import("@/lib/documentos-matricula.server");
    try {
      return await obtenerUrlDocumentoImpl(data.accessToken, data.documentoId);
    } catch (e) {
      // Mensajes genéricos: no distinguen "no existe" de "sin permiso".
      if (e instanceof NoAutorizado) throw new Error("Sin permiso para este documento");
      if (e instanceof DocumentoNoDisponible) throw new Error(e.message);
      throw new Error("Servicio temporalmente no disponible");
    }
  });
