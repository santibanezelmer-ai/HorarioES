import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const diagnosticoConfiguracion = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({ accessToken: z.string().min(1) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { diagnosticoConfiguracionImpl } = await import("@/lib/diagnostico.server");
    return diagnosticoConfiguracionImpl(data.accessToken);
  });
