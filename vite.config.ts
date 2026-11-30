// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Cron de Vercel (Matrícula pública segura v7, R2): ÚNICA declaración del proyecto.
// En Vercel, Nitro escribe .vercel/output/config.json, y Vercel también agrega los `crons` de
// vercel.json: declararlo en ambos lugares hace fallar el build por cron duplicado. Por eso
// vercel.json NO declara crons y el cron vive solo aquí. Diario (válido en todos los planes).
// La ruta exige Authorization: Bearer CRON_SECRET (src/lib/cron-matriculas.server.ts).
const crons = [{ path: "/api/cron/matriculas", schedule: "17 7 * * *" }];

// El tipo de `nitro` del wrapper solo declara preset/output/cloudflare, pero el objeto completo
// se reenvía a nitro(). `vercel.config` es una opción estable del preset de Vercel de Nitro.
// No se fija `preset`: Vercel sigue autodetectándose (NITRO_PRESET o entorno de Vercel).
const nitro = { vercel: { config: { crons } } } as unknown as { preset?: string };

export default defineConfig({ nitro });
