// Orden de estudiantes en los selectores de Inspectoría: curso → número de lista → apellido.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/orden-alumnos.test.ts /tmp/oa.cjs && node /tmp/oa.cjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ordenarPorCursoYLista } from "@/lib/orden-alumnos";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

// Datos del colegio Porvenir (archivo de importación del repositorio)
const datos = JSON.parse(
  readFileSync(join(process.cwd(), "import_colegio_porvenir.json"), "utf8"),
) as {
  cursos: Array<{ nombre: string }>;
  alumnos: Array<{
    curso: string;
    nombres: string;
    apellidos: string;
    numero_lista: number | null;
  }>;
};
const cursos = datos.cursos.map((c) => ({ id: c.nombre, nombre: c.nombre }));
const alumnos = datos.alumnos
  .slice()
  .reverse() // desordenar respecto del archivo
  .map((a) => ({ ...a, curso_id: a.curso }));

const ordenados = ordenarPorCursoYLista(alumnos, cursos);
const cuarto = ordenados.filter((a) => a.curso_id === "4° Básico");
caso(
  "4° Básico: el n° 1 (Dante Damian) va primero",
  cuarto[0]?.numero_lista === 1,
  `${cuarto[0]?.apellidos} ${cuarto[0]?.nombres}`,
);
const ultima = cuarto[cuarto.length - 1];
caso(
  "4° Básico: Nallal Calancie (n° 16) va al final",
  ultima?.nombres === "nallal" && ultima?.numero_lista === 16,
  `${ultima?.apellidos} ${ultima?.nombres}`,
);
caso(
  "4° Básico: números de lista en orden creciente",
  cuarto.every((a, i) => i === 0 || (a.numero_lista ?? 0) > (cuarto[i - 1].numero_lista ?? 0)),
);

// Cada curso aparece en un solo bloque contiguo y en el orden de la lista de cursos
const bloques = ordenados.map((a) => a.curso_id).filter((c, i, arr) => i === 0 || c !== arr[i - 1]);
caso(
  "Cada curso forma un bloque contiguo",
  new Set(bloques).size === bloques.length,
  bloques.join(" | "),
);
const orden = cursos.map((c) => c.id).filter((c) => bloques.includes(c));
caso(
  "Los cursos siguen el orden de la lista de cursos",
  JSON.stringify(bloques) === JSON.stringify(orden),
);

// Sin número de lista y sin curso: al final
const extra = ordenarPorCursoYLista(
  [
    { curso_id: "B", numero_lista: null, apellidos: "Zeta", nombres: "Ana" },
    { curso_id: null, numero_lista: 1, apellidos: "Alfa", nombres: "Sin curso" },
    { curso_id: "B", numero_lista: 2, apellidos: "Beta", nombres: "Luis" },
    { curso_id: "A", numero_lista: 3, apellidos: "Gama", nombres: "Eva" },
    { curso_id: "B", numero_lista: null, apellidos: "alba", nombres: "Rosa" },
  ],
  [{ id: "A" }, { id: "B" }],
);
caso(
  "Sin número al final del curso (por apellido, sin distinguir mayúsculas) y sin curso al final",
  extra.map((a) => a.nombres).join(",") === "Eva,Luis,Rosa,Ana,Sin curso",
  extra.map((a) => a.nombres).join(","),
);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
