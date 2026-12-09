// Informes de notas: quién puede generar qué curso, validación previa a la generación masiva,
// lectura paginada (> 1.000 filas) y asignaturas de la ficha.
// Uso: node pruebas/construir-esm.mjs pruebas/informes-permisos.test.ts
import { cursosPermitidos, validarGeneracion } from "@/lib/informes-permisos";
import { asignaturasDelCurso, leerTodo } from "@/lib/informes-datos";
import type { AppRole } from "@/lib/roles";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

const cursos = [
  { id: "c4", nombre: "4° Básico", prof_jefe_id: "doc-ana" },
  { id: "c5", nombre: "5° Básico", prof_jefe_id: "doc-luis" },
  { id: "c6", nombre: "6° Básico", prof_jefe_id: null },
];
const ids = (r: AppRole[], d: string | null) =>
  cursosPermitidos(r, d, cursos)
    .map((c) => c.id)
    .join(",");

caso(
  "Administración, dirección y UTP: todos los cursos",
  ids(["admin"], null) === "c4,c5,c6" &&
    ids(["direccion"], null) === "c4,c5,c6" &&
    ids(["utp"], null) === "c4,c5,c6",
);
caso("Docente profesor jefe: solo su curso", ids(["docente"], "doc-ana") === "c4");
caso("Docente que no es profesor jefe: ningún curso", ids(["docente"], "doc-otro") === "");
caso("Docente sin ficha docente vinculada: ningún curso", ids(["docente"], null) === "");
caso(
  "Inspectoría, apoderado, editor y lectura: ningún curso",
  ["inspectoria", "apoderado", "editor", "viewer"].every(
    (r) => ids([r as AppRole], "doc-ana") === "",
  ),
);
caso("Docente con rol de gestión: todos", ids(["docente", "utp"], "doc-ana") === "c4,c5,c6");
caso(
  "Superadmin dentro de un colegio: todos; solo plataforma: ninguno",
  ids(["superadmin", "admin"], null) === "c4,c5,c6" && ids(["superadmin"], null) === "",
);

const alumnos = [
  { id: "a1", curso_id: "c4" },
  { id: "a2", curso_id: "c4" },
  { id: "b1", curso_id: "c5" },
];
const v1 = validarGeneracion(["docente"], "doc-ana", cursos[0], alumnos, ["a1", "a2"]);
caso("Generación masiva del curso propio: permitida", v1.ok);
const v2 = validarGeneracion(["docente"], "doc-ana", cursos[1], alumnos, ["b1"]);
caso("Generación de un curso ajeno: rechazada", !v2.ok);
const v3 = validarGeneracion(["docente"], "doc-ana", cursos[0], alumnos, ["a1", "b1"]);
caso("Selección con estudiantes de otro curso: rechazada", !v3.ok);
const v4 = validarGeneracion(["admin"], null, cursos[0], alumnos, []);
caso("Sin estudiantes seleccionados: rechazada", !v4.ok);

// Lectura paginada: 2.345 filas en páginas de 1.000
const total = 2345;
const pedidas: Array<[number, number]> = [];
const filas = await leerTodo<number>(async (a, b) => {
  pedidas.push([a, b]);
  const data = Array.from({ length: Math.max(0, Math.min(b, total - 1) - a + 1) }, (_, i) => a + i);
  return { data, error: null };
});
caso(
  "Paginación: lee todas las filas (> 1.000)",
  filas.length === total && filas[total - 1] === total - 1,
  `${filas.length} filas en ${pedidas.length} páginas`,
);
let error = "";
try {
  await leerTodo(async () => ({ data: null, error: { message: "permission denied" } }));
} catch (e) {
  error = (e as Error).message;
}
caso(
  "Paginación: un error de permisos se informa (no devuelve vacío)",
  error === "permission denied",
);

// Asignaturas de la ficha
const todas = [
  { id: "len", nombre: "Lenguaje", orden: 1 },
  { id: "mat", nombre: "Matemáticas", orden: 2 },
  { id: "tal", nombre: "Taller", orden: 3 },
  { id: "ori", nombre: "Orientación", orden: 4 },
  { id: "ing", nombre: "Inglés", orden: 5 },
];
const conf = asignaturasDelCurso(
  { asignaturas: { len: 6, mat: 6, ori: 1, tal: 0 } },
  todas,
  new Set(["ing"]),
);
caso(
  "Asignaturas: las del curso (horas > 0) + las que tienen notas, en orden institucional",
  conf.map((a) => a.id).join(",") === "len,mat,ori,ing",
);
const sinConf = asignaturasDelCurso({ asignaturas: {} }, todas, new Set(["mat"]));
caso(
  "Curso sin asignaturas configuradas: las con notas + conceptuales",
  sinConf.map((a) => a.id).join(",") === "mat,ori",
);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
