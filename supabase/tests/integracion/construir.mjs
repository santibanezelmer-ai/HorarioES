// Empaqueta una prueba con el código REAL de src/, sustituyendo solo el cliente Supabase
// (por el adaptador de PostgreSQL local) y @tanstack/react-start/server.
// Uso: node construir.mjs <repo> <entrada.ts> <salida.cjs>
import path from "node:path";
import { createRequire } from "node:module";
const [repo, entrada, salida] = process.argv.slice(2);
const { build } = createRequire(path.join(repo, "package.json"))("esbuild");
const aqui = path.dirname(new URL(import.meta.url).pathname);
await build({
  entryPoints: [entrada],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: salida,
  logLevel: "warning",
  external: ["pg"],
  plugins: [
    {
      name: "dobles",
      setup(b) {
        b.onResolve({ filter: /^@\/lib\/supabase-admin-estricto\.server$/ }, () => ({
          path: path.join(aqui, "doble-admin.ts"),
        }));
        b.onResolve({ filter: /^@tanstack\/react-start\/server$/ }, () => ({
          path: path.join(aqui, "doble-start-server.ts"),
        }));
        b.onResolve({ filter: /^@\// }, (a) =>
          b.resolve("./" + a.path.slice(2), { resolveDir: path.join(repo, "src"), kind: a.kind }),
        );
      },
    },
  ],
});
