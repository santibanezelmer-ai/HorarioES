// Empaqueta y ejecuta una prueba como módulo ES (necesario para dependencias solo-ESM como
// @react-pdf/renderer). Las dependencias quedan externas y se resuelven desde node_modules.
// Uso: node pruebas/construir-esm.mjs <entrada.tsx> [argumentos…]
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";

const repo = process.cwd();
const [entrada] = process.argv.slice(2);
const { build } = createRequire(path.join(repo, "package.json"))("esbuild");
const dir = path.join(repo, "node_modules", ".cache", "pruebas-esm");
mkdirSync(dir, { recursive: true });
const salida = path.join(dir, `${path.basename(entrada).replace(/\.[^.]+$/, "")}.mjs`);
await build({
  entryPoints: [entrada],
  bundle: true,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  packages: "external",
  outfile: salida,
  logLevel: "warning",
  plugins: [
    {
      name: "alias",
      setup(b) {
        b.onResolve({ filter: /^@\// }, (a) =>
          b.resolve("./" + a.path.slice(2), { resolveDir: path.join(repo, "src"), kind: a.kind }),
        );
      },
    },
  ],
});
await import(pathToFileURL(salida).href);
