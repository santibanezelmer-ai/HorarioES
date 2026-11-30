// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { readFileSync } from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Cron de Vercel (Matrícula pública segura v7, R2). En Vercel, Nitro escribe
// .vercel/output/config.json y no copia los `crons` de vercel.json; se registran aquí, a partir
// del MISMO vercel.json, para que haya una sola fuente y ambos mecanismos coincidan.
// La ruta exige Authorization: Bearer CRON_SECRET (src/lib/cron-matriculas.server.ts).
const { crons } = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8")) as {
  crons: Array<{ path: string; schedule: string }>;
};

// El tipo de `nitro` del wrapper solo declara preset/output/cloudflare, pero el objeto completo
// se reenvía a nitro(). `vercel.config` es una opción estable del preset de Vercel de Nitro.
// No se fija `preset`: Vercel sigue autodetectándose (NITRO_PRESET o entorno de Vercel).
const nitro = { vercel: { config: { crons } } } as unknown as { preset?: string };

export default defineConfig({ nitro });
