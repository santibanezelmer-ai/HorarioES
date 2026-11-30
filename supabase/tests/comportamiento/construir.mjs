// Empaqueta la prueba sustituyendo SOLO el cliente Supabase por el falso.
import path from "node:path";
import { createRequire } from "node:module";
const [repo, entrada, salida] = process.argv.slice(2);
const { build } = createRequire(path.join(repo, "package.json"))("esbuild");
const aqui = path.dirname(new URL(import.meta.url).pathname);
await build({
  entryPoints: [entrada],
  bundle: true,
  platform: "node",
  outfile: salida,
  logLevel: "warning",
  plugins: [
    {
      name: "falso",
      setup(b) {
        b.onResolve({ filter: /^@\/lib\/supabase-admin-estricto\.server$/ }, () => ({
          path: path.join(aqui, "admin-falso.ts"),
        }));
        b.onResolve({ filter: /^@tanstack\/react-start\/server$/ }, () => ({
          path: path.join(aqui, "..", "integracion", "doble-start-server.ts"),
        }));
        b.onResolve({ filter: /^@\// }, (a) =>
          b.resolve("./" + a.path.slice(2), { resolveDir: path.join(repo, "src"), kind: a.kind }),
        );
      },
    },
  ],
});
