// Empaqueta una prueba de interfaz con el alias @/ → src/. Uso: node construir.mjs <repo> <entrada> <salida>
import path from "node:path";
import { createRequire } from "node:module";
const [repo, entrada, salida] = process.argv.slice(2);
const { build } = createRequire(path.join(repo, "package.json"))("esbuild");
await build({
  entryPoints: [entrada], bundle: true, platform: "node", format: "cjs", outfile: salida, logLevel: "warning",
  plugins: [{ name: "alias", setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: path.join(repo, "src"), kind: a.kind }));
  } }],
});
