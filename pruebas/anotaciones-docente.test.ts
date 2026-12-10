// Prueba: Convivencia es un módulo independiente (/convivencia). El docente ve «Anotaciones y
// convivencia» y nada de Inspectoría; inspectoría, dirección y admin conservan todo; familia,
// editor, viewer y UTP no ganan acceso. Recorre las 512 combinaciones de roles.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/anotaciones-docente.test.ts /tmp/anot.cjs && node /tmp/anot.cjs
import { readFileSync } from "node:fs";
import { navegacionVisible, rutaActiva, rutasVisibles, ubicacionActual } from "@/lib/navegacion";
import { isPlatformOnly, type AppRole } from "@/lib/roles";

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
const CONV = "/convivencia";
const SOLO_INSPECTORIA = ["/inspectoria", "/inspectoria/atrasos"];
const GESTION_INSPECTORIA: AppRole[] = ["admin", "direccion", "inspectoria"];

let fallos = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    fallos++;
    if (fallos <= 10) console.log("FAIL", msg);
  }
};

for (let mask = 0; mask < 1 << TODOS.length; mask++) {
  const roles = TODOS.filter((_, i) => mask & (1 << i));
  const rutas = new Set(rutasVisibles(roles).map((r) => r.to));
  const superConColegio = roles.includes("superadmin") && !isPlatformOnly(roles);
  const gestion = superConColegio || roles.some((r) => GESTION_INSPECTORIA.includes(r));
  const esperaConvivencia = gestion || roles.includes("docente");
  check(
    rutas.has(CONV) === esperaConvivencia,
    `${JSON.stringify(roles)} convivencia=${rutas.has(CONV)} esperado=${esperaConvivencia}`,
  );
  for (const r of SOLO_INSPECTORIA)
    check(
      rutas.has(r) === gestion,
      `${JSON.stringify(roles)} ${r}=${rutas.has(r)} esperado=${gestion}`,
    );
}

const ver = (roles: AppRole[]) => rutasVisibles(roles).map((r) => r.to);
const casos: Array<[string, AppRole[], boolean, boolean]> = [
  // nombre, roles, ve convivencia, ve panel/atrasos
  ["docente", ["docente"], true, false],
  ["inspectoria", ["inspectoria"], true, true],
  ["admin", ["admin"], true, true],
  ["direccion", ["direccion"], true, true],
  ["utp", ["utp"], false, false],
  ["familia (apoderado)", ["apoderado"], false, false],
  ["viewer", ["viewer"], false, false],
  ["editor", ["editor"], false, false],
  ["superadmin de plataforma", ["superadmin"], false, false],
];
for (const [nombre, roles, conv, insp] of casos) {
  const v = ver(roles);
  const ok =
    v.includes(CONV) === conv &&
    v.includes("/inspectoria") === insp &&
    v.includes("/inspectoria/atrasos") === insp;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${nombre}: Anotaciones=${v.includes(CONV)} Panel/Atrasos=${v.includes("/inspectoria")}/${v.includes("/inspectoria/atrasos")}`,
  );
  if (!ok) fallos++;
}

// La ruta antigua ya no aparece en el menú (solo redirige)
const antigua = TODOS.some((r) =>
  rutasVisibles([r]).some((x) => x.to === "/inspectoria/convivencia"),
);
console.log(`${antigua ? "FAIL" : "PASS"} /inspectoria/convivencia no aparece en ningún menú`);
if (antigua) fallos++;

// Entradas independientes: Convivencia no cuelga de Inspectoría ni comparte prefijo de ruta
const entradas = navegacionVisible(["admin"]).flatMap((g) => g.entradas);
const insp = entradas.find((e) => e.id === "inspectoria");
const conv = entradas.find((e) => e.id === "convivencia");
const okIndep =
  !!insp &&
  !!conv &&
  conv.modulo === "convivencia" &&
  insp.modulo === "inspectoria" &&
  conv.to === CONV &&
  !conv.hijos &&
  !(insp.hijos ?? []).some((h) => h.to === CONV) &&
  !rutaActiva(CONV, "/inspectoria") &&
  ubicacionActual("/inspectoria")?.pagina === "Panel general" &&
  ubicacionActual(CONV)?.seccion === undefined;
console.log(`${okIndep ? "PASS" : "FAIL"} Inspectoría y Convivencia son entradas independientes`);
if (!okIndep) fallos++;

// Redirección de la ruta antigua
const red = readFileSync("src/routes/inspectoria.convivencia.tsx", "utf8");
const okRed =
  /redirect\(\{\s*to:\s*"\/convivencia"/.test(red) &&
  /createFileRoute\("\/inspectoria\/convivencia"\)/.test(red);
console.log(`${okRed ? "PASS" : "FAIL"} /inspectoria/convivencia redirige a /convivencia`);
if (!okRed) fallos++;

// Una sola entrada para la ruta (sin duplicados) y migas coherentes
const docente = rutasVisibles(["docente"]).filter((r) => r.to === CONV);
const u = ubicacionActual(CONV);
const okUnica =
  docente.length === 1 &&
  docente[0].label === "Anotaciones y convivencia" &&
  u?.pagina === "Anotaciones y convivencia";
console.log(
  `${okUnica ? "PASS" : "FAIL"} una sola entrada «Anotaciones y convivencia» y migas coherentes`,
);
if (!okUnica) fallos++;

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK (512 combinaciones)");
process.exit(fallos ? 1 : 0);
