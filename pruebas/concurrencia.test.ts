// enParalelo: límite de simultaneidad, orden de resultados y propagación del primer error.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/concurrencia.test.ts /tmp/cc.cjs && node /tmp/cc.cjs
import { enParalelo } from "@/lib/concurrencia";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let activas = 0,
    maximo = 0;
  const res = await enParalelo([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
    activas++;
    maximo = Math.max(maximo, activas);
    await esperar(n * 3);
    activas--;
    return n * 10;
  });
  caso("respeta el límite de 3 simultáneas", maximo === 3, `máximo ${maximo}`);
  caso("resultados en el orden de entrada", JSON.stringify(res) === "[50,10,40,20,30,60,70]");

  caso("lista vacía", (await enParalelo([], 4, async () => 1)).length === 0);

  let iniciadas = 0;
  let error: unknown = null;
  try {
    await enParalelo([1, 2, 3, 4, 5, 6, 7, 8], 2, async (n) => {
      iniciadas++;
      await esperar(2);
      if (n === 2) throw new Error("falla 2");
    });
  } catch (e) {
    error = e;
  }
  caso("propaga el error", error instanceof Error && error.message === "falla 2");
  caso("no inicia tareas nuevas tras el error", iniciadas < 8, `iniciadas ${iniciadas}`);

  console.log(fallos ? `\n${fallos} FALLOS` : "\nTODO OK");
  process.exit(fallos ? 1 : 0);
})();
