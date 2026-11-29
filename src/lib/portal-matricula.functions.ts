import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const estadoPortalMatricula = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        slug: z
          .string()
          .min(1)
          .max(64)
          .regex(/^[a-zA-Z0-9_-]+$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async () => {
    const { estadoPortalMatriculaImpl } = await import("@/lib/portal-matricula.server");
    return estadoPortalMatriculaImpl();
  });
