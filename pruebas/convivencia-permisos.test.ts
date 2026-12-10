// Prueba: los permisos de la pantalla Convivencia coinciden con RLS de public.anotaciones.
//   · esSoloDocente ≡ c2_rls.c2_colegios_docente_solo (06): docente, sin admin/direccion/
//     inspectoria/utp/editor y sin superadmin global.
//   · puedeEliminarAnotaciones ≡ public.can_edit (anotaciones_delete_priv): superadmin, admin,
//     editor o utp. Dirección e inspectoría no borran (permisos actuales).
//   · rolesEnColegio: solo el colegio activo; superadmin solo si es global (colegio_id nulo).
// Uso: node pruebas/construir.mjs "$PWD" pruebas/convivencia-permisos.test.ts /tmp/cp.cjs && node /tmp/cp.cjs
import {
  alumnosSeleccionables,
  cursosAsignados,
  esSoloDocente,
  puedeEliminarAnotaciones,
  rolesEnColegio,
  type FilaRol,
} from "@/lib/convivencia-permisos";
import type { AppRole } from "@/lib/roles";

const TODOS: AppRole[] = [
  "superadmin",
  "admin",
  "direccion",
  "utp",
  "inspectoria",
  "docente",
  "apoderado",
  "editor",
  "viewer",
];
let fallos = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    fallos++;
    if (fallos <= 10) console.log("FAIL", msg);
  }
};

// Modelo SQL de referencia, escrito aparte de la implementación
const sqlSoloDocente = (r: AppRole[]) =>
  r.includes("docente") &&
  !r.includes("superadmin") &&
  !["admin", "direccion", "inspectoria", "utp", "editor"].some((g) => r.includes(g as AppRole));
const sqlCanEdit = (r: AppRole[]) =>
  r.includes("superadmin") || ["admin", "editor", "utp"].some((g) => r.includes(g as AppRole));

for (let mask = 0; mask < 1 << TODOS.length; mask++) {
  const roles = TODOS.filter((_, i) => mask & (1 << i));
  check(esSoloDocente(roles) === sqlSoloDocente(roles), `soloDocente ${JSON.stringify(roles)}`);
  check(puedeEliminarAnotaciones(roles) === sqlCanEdit(roles), `eliminar ${JSON.stringify(roles)}`);
}

const casos: Array<[string, AppRole[], boolean, boolean]> = [
  // nombre, roles, solo docente, puede eliminar
  ["docente", ["docente"], true, false],
  ["docente + viewer", ["docente", "viewer"], true, false],
  ["docente + inspectoría", ["docente", "inspectoria"], false, false],
  ["docente + utp", ["docente", "utp"], false, true],
  ["inspectoría", ["inspectoria"], false, false],
  ["dirección", ["direccion"], false, false],
  ["admin", ["admin"], false, true],
  ["editor", ["editor"], false, true],
  ["utp", ["utp"], false, true],
  ["superadmin", ["superadmin"], false, true],
  ["viewer", ["viewer"], false, false],
];
for (const [n, r, sd, el] of casos) {
  const ok = esSoloDocente(r) === sd && puedeEliminarAnotaciones(r) === el;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${n}: soloDocente=${esSoloDocente(r)} eliminar=${puedeEliminarAnotaciones(r)}`,
  );
  if (!ok) fallos++;
}

// Roles mixtos por colegio: se evalúa el colegio activo
const A = "colegio-a",
  B = "colegio-b";
const filas: FilaRol[] = [
  { role: "docente", colegio_id: A },
  { role: "direccion", colegio_id: B },
  { role: "superadmin", colegio_id: A }, // superadmin con colegio: public.is_superadmin no lo cuenta
];
const enA = rolesEnColegio(filas, A),
  enB = rolesEnColegio(filas, B);
const okMixto =
  esSoloDocente(enA) &&
  !puedeEliminarAnotaciones(enA) &&
  !esSoloDocente(enB) &&
  !puedeEliminarAnotaciones(enB) &&
  enB.join() === "direccion" &&
  rolesEnColegio(
    [
      { role: "superadmin", colegio_id: null },
      { role: "docente", colegio_id: A },
    ],
    A,
  ).includes("superadmin") &&
  rolesEnColegio(filas, null).length === 0;
console.log(
  `${okMixto ? "PASS" : "FAIL"} roles mixtos: docente en A (acotado) y dirección en B (sin cambios)`,
);
if (!okMixto) fallos++;

// Cursos asignados: jefe, titular y asistente; nada sin docente vinculado
const cursos = [
  { id: "c1", prof_jefe_id: "d1" },
  { id: "c2", prof_jefe_id: null },
  { id: "c3", prof_jefe_id: "d9" },
  { id: "c4", prof_jefe_id: null },
];
const bloques = [
  { curso_id: "c2", docente_id: "d1", asistente_id: null },
  { curso_id: "c4", docente_id: "d9", asistente_id: "d1" },
  { curso_id: "c3", docente_id: "d9", asistente_id: null },
];
const mis = cursosAsignados("d1", cursos, bloques);
const okCursos =
  [...mis].sort().join() === "c1,c2,c4" &&
  cursosAsignados(null, cursos, bloques).size === 0 &&
  cursosAsignados("d7", cursos, bloques).size === 0;
console.log(
  `${okCursos ? "PASS" : "FAIL"} cursos asignados: jefe + titular + asistente (${[...mis].sort().join()})`,
);
if (!okCursos) fallos++;

const alumnos = [
  { id: "a1", curso_id: "c1" },
  { id: "a3", curso_id: "c3" },
  { id: "a4", curso_id: "c4" },
  { id: "ax", curso_id: null },
];
const okAl =
  alumnosSeleccionables(alumnos, true, mis)
    .map((a) => a.id)
    .join() === "a1,a4" &&
  alumnosSeleccionables(alumnos, false, mis).length === 4 &&
  alumnosSeleccionables(alumnos, true, new Set()).length === 0;
console.log(
  `${okAl ? "PASS" : "FAIL"} selector: el docente solo ve alumnos de sus cursos; gestión ve todos`,
);
if (!okAl) fallos++;

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK (512 combinaciones + casos)");
process.exit(fallos ? 1 : 0);
