// Prueba: la navegación nueva expone EXACTAMENTE las mismas rutas que el menú anterior para cada
// combinación de roles (2^9 = 512), con una única excepción autorizada (Fase 1.1): las familias
// (solo apoderado) no ven «Dashboard», porque /dashboard las redirige a /intranet. Reproduce la lógica del AppSidebar anterior a partir de
// MODULES: módulo visible con canAccessModule; sub-ítems con la misma regla; los elementos
// "Pronto" (comingSoon) nunca fueron enlaces y no cuentan.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/navegacion.test.ts /tmp/nav.cjs && node /tmp/nav.cjs
import { MODULES, canAccessModule, isPlatformOnly, type AppRole } from "@/lib/roles";
import { esFamilia, puntuarBusqueda, rutasVisibles, ubicacionActual } from "@/lib/navegacion";

const TODOS: AppRole[] = ["superadmin", "admin", "direccion", "utp", "inspectoria", "docente", "apoderado", "editor", "viewer"];

function rutasMenuAnterior(roles: AppRole[]): Set<string> {
  const out = new Set<string>();
  for (const m of MODULES.filter((mm) => canAccessModule(roles, mm))) {
    if (!m.items || m.items.length === 0) {
      if (!m.comingSoon) out.add(m.to);
      continue;
    }
    for (const it of m.items) {
      const ok =
        !it.roles || (roles.includes("superadmin") && !isPlatformOnly(roles)) || it.roles.some((r) => roles.includes(r));
      if (ok && !it.comingSoon) out.add(it.to);
    }
  }
  return out;
}

let fallos = 0;
let casos = 0;
let excepcionesFamilia = 0;
let dashboardPerdido = 0;
for (let mask = 0; mask < 1 << TODOS.length; mask++) {
  const roles = TODOS.filter((_, i) => mask & (1 << i));
  const antes = rutasMenuAnterior(roles);
  if (esFamilia(roles)) {
    if (antes.delete("/dashboard")) excepcionesFamilia++;
  } else if (antes.has("/dashboard") && !rutasVisibles(roles).some((r) => r.to === "/dashboard")) {
    dashboardPerdido++;
  }
  const ahoraLista = rutasVisibles(roles).map((r) => r.to);
  const ahora = new Set(ahoraLista);
  casos++;
  const faltan = [...antes].filter((r) => !ahora.has(r));
  const sobran = [...ahora].filter((r) => !antes.has(r));
  const duplicadas = ahoraLista.length !== ahora.size;
  if (faltan.length || sobran.length || duplicadas) {
    fallos++;
    if (fallos <= 5) console.log("FAIL", JSON.stringify(roles), { faltan, sobran, duplicadas });
  }
}
console.log(`${casos} combinaciones de roles: ${casos - fallos} idénticas, ${fallos} distintas`);
console.log(`excepción autorizada: «Dashboard» oculto en ${excepcionesFamilia} combinación(es) solo-familia`);
console.log(`${dashboardPerdido === 0 ? "PASS" : "FAIL"} ningún rol de personal pierde «Dashboard»`);
if (dashboardPerdido) fallos++;

// Rutas que existían en el menú anterior: todas deben seguir alcanzables por algún rol
const todasAntes = new Set<string>();
for (let mask = 0; mask < 1 << TODOS.length; mask++) for (const r of rutasMenuAnterior(TODOS.filter((_, i) => mask & (1 << i)))) todasAntes.add(r);
console.log(`rutas enlazadas por el menú anterior: ${todasAntes.size}`);

// Ubicación para cabecera/migas
const u = ubicacionActual("/matricula/abc");
const u2 = ubicacionActual("/inspectoria/atrasos");
const okUb = u?.pagina === "Matrícula" && u2?.pagina === "Atrasos y retiros" && u2?.seccion === "Inspectoría";
console.log(`${okUb ? "PASS" : "FAIL"} ubicación más específica (/matricula/abc → Matrícula; /inspectoria/atrasos → Inspectoría › Atrasos y retiros)`);
if (!okUb) fallos++;

// Buscador: exactas antes que parciales; sin coincidencias difusas por letras sueltas
const r = (label: string, grupo = "Gestión escolar", seccion?: string) => ({ label, grupo, seccion });
const okBusq =
  puntuarBusqueda(r("Matrícula"), "matricula") > puntuarBusqueda(r("Gestión de matrícula"), "matricula") &&
  puntuarBusqueda(r("Horarios"), "horarios") > puntuarBusqueda(r("Ver horarios", "Gestión escolar", "Horarios"), "horarios") &&
  puntuarBusqueda(r("Dashboard", "Inicio"), "hor") === 0 &&
  puntuarBusqueda(r("Conflictos", "Gestión escolar", "Horarios"), "hor") > 0;
console.log(`${okBusq ? "PASS" : "FAIL"} relevancia del buscador (exacta > parcial; «hor» no devuelve Dashboard)`);
if (!okBusq) fallos++;

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
