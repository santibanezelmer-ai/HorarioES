// Prueba: reemplazos vigentes en Convivencia (C2, decisión D), con el mismo criterio que
// c2_rls.c2_slots_reemplazo / c2_cursos_reemplazo / c2_asignaturas_reemplazo (06):
//   · Vigente: fecha de Chile entre fecha_inicio y fecha_fin (ambas inclusive).
//   · Mismo colegio que el colegio activo; con titular y titular distinto del propio docente.
//   · asignaturas null/[]/{} → toda la carga del titular (bloques como titular o asistente + jefatura).
//   · Lista de UUID → solo bloques de esas asignaturas, sin jefatura. Otro formato → nada.
//   · Vencidos, futuros, de otro colegio o sin titular → nada. Nunca cursos ajenos.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/convivencia-reemplazos.test.ts /tmp/cr.cjs && node /tmp/cr.cjs
import {
  alumnosSeleccionables,
  asignaturasReemplazo,
  cursosAsignados,
  cursosReemplazo,
  fechaChile,
  reemplazosVigentes,
  type FilaReemplazo,
} from "@/lib/convivencia-permisos";

let fallos = 0;
let total = 0;
const check = (ok: boolean, msg: string) => {
  total++;
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) fallos++;
};
const lista = (s: Set<string>) => [...s].sort().join(",") || "-";

// ── Escenario (igual que la réplica): colegio A y B ──
const A = "colegio-a";
const B = "colegio-b";
const M = "0000000a-0000-4000-8000-00000000000a"; // Matemática
const L = "0000000b-0000-4000-8000-00000000000b"; // Lenguaje
const T = "titular-t"; // titular en A
const YO = "reemplazante"; // docente que consulta
const OTRO = "docente-otro";
const cursos = [
  { id: "X1", prof_jefe_id: null }, // T titular de M
  { id: "X2", prof_jefe_id: null }, // OTRO titular, T asistente (L)
  { id: "X3", prof_jefe_id: T }, // T profesor jefe
  { id: "X4", prof_jefe_id: null }, // ajeno (OTRO)
];
const bloques = [
  { curso_id: "X1", docente_id: T, asistente_id: null, asignatura_id: M },
  { curso_id: "X2", docente_id: OTRO, asistente_id: T, asignatura_id: L },
  { curso_id: "X4", docente_id: OTRO, asistente_id: null, asignatura_id: M },
];
const alumnos = [
  { id: "x1a", curso_id: "X1" },
  { id: "x2a", curso_id: "X2" },
  { id: "x3a", curso_id: "X3" },
  { id: "x4a", curso_id: "X4" },
];
const HOY = "2026-12-10";
const r = (o: Partial<FilaReemplazo>): FilaReemplazo => ({
  docente_id: YO,
  titular_id: T,
  colegio_id: A,
  fecha_inicio: "2026-12-01",
  fecha_fin: "2026-12-20",
  asignaturas: [],
  ...o,
});
// Cursos del docente = propios (no tiene) ∪ reemplazo vigente; alumnos seleccionables por esos cursos.
const resolver = (filas: FilaReemplazo[], colegio = A, hoy = HOY) => {
  const vig = reemplazosVigentes(YO, colegio, filas, hoy);
  const mis = cursosAsignados(YO, cursos, bloques);
  for (const c of cursosReemplazo(vig, cursos, bloques)) mis.add(c);
  const al = alumnosSeleccionables(alumnos, true, mis).map((a) => a.id);
  return { cursos: lista(mis), alumnos: al.join(",") || "-" };
};

const casos: Array<[string, FilaReemplazo[], string, string, string?, string?]> = [
  ["vigente · toda la carga ([])", [r({})], "X1,X2,X3", "x1a,x2a,x3a"],
  ["vigente · asignaturas null", [r({ asignaturas: null })], "X1,X2,X3", "x1a,x2a,x3a"],
  ["vigente · asignaturas {}", [r({ asignaturas: {} })], "X1,X2,X3", "x1a,x2a,x3a"],
  ["vigente · solo Matemática (sin jefatura)", [r({ asignaturas: [M] })], "X1", "x1a"],
  ["vigente · solo Lenguaje (asistente)", [r({ asignaturas: [L] })], "X2", "x2a"],
  ["vigente · UUID en mayúsculas", [r({ asignaturas: [M.toUpperCase()] })], "X1", "x1a"],
  ["vigente · comienza hoy", [r({ fecha_inicio: HOY })], "X1,X2,X3", "x1a,x2a,x3a"],
  ["vigente · termina hoy", [r({ fecha_fin: HOY })], "X1,X2,X3", "x1a,x2a,x3a"],
  ["vencido ayer", [r({ fecha_fin: "2026-12-09" })], "-", "-"],
  ["futuro (desde mañana)", [r({ fecha_inicio: "2026-12-11" })], "-", "-"],
  ["reemplazo de otro colegio", [r({ colegio_id: B })], "-", "-"],
  ["colegio activo B con reemplazo en A", [r({})], "-", "-", B],
  ["sin titular", [r({ titular_id: null })], "-", "-"],
  ["titular = él mismo", [r({ titular_id: YO })], "-", "-"],
  ["reemplazo de otro docente", [r({ docente_id: OTRO })], "-", "-"],
  ["asignaturas con nombres (no UUID)", [r({ asignaturas: ["Matemática"] })], "-", "-"],
  ["asignaturas mezcla válida/no válida", [r({ asignaturas: [M, 7] })], "-", "-"],
  ["asignaturas texto suelto", [r({ asignaturas: "Matemática" })], "-", "-"],
  ["asignaturas objeto con datos", [r({ asignaturas: { a: M } })], "-", "-"],
  ["sin reemplazos", [], "-", "-"],
  [
    "vigente M + vencido total (solo cuenta el vigente)",
    [r({ asignaturas: [M] }), r({ fecha_fin: "2026-12-05" })],
    "X1",
    "x1a",
  ],
];
for (const [nombre, filas, eCursos, eAlumnos, colegio] of casos) {
  const out = resolver(filas, colegio ?? A);
  check(
    out.cursos === eCursos && out.alumnos === eAlumnos,
    `${nombre}: cursos=${out.cursos} alumnos=${out.alumnos}` +
      (out.cursos === eCursos && out.alumnos === eAlumnos
        ? ""
        : ` (esperado cursos=${eCursos} alumnos=${eAlumnos})`),
  );
}

// Nunca un curso ajeno (X4) ni de otro colegio, para cualquier combinación de fechas y formatos.
const fechas = ["2026-11-30", "2026-12-01", "2026-12-09", HOY, "2026-12-11", "2026-12-31"];
const formatos: unknown[] = [null, [], {}, [M], [L], [M, L], ["x"], "M", 3, { a: 1 }];
let ajenos = 0;
let combos = 0;
for (const ini of fechas)
  for (const fin of fechas)
    for (const asig of formatos)
      for (const col of [A, B])
        for (const tit of [T, null, YO, OTRO]) {
          combos++;
          const out = resolver([
            r({
              fecha_inicio: ini,
              fecha_fin: fin,
              asignaturas: asig,
              colegio_id: col,
              titular_id: tit,
            }),
          ]);
          const vigente = ini <= HOY && HOY <= fin && col === A && tit !== null && tit !== YO;
          if (out.cursos.includes("X4") && tit !== OTRO) ajenos++;
          if (!vigente && out.cursos !== "-") ajenos++;
        }
check(
  ajenos === 0,
  `${combos} combinaciones: sin cursos ajenos ni acceso fuera de período/colegio`,
);

// Parser de asignaturas.
check(
  asignaturasReemplazo(null) === null && asignaturasReemplazo(undefined) === null,
  "asignaturas null → toda la carga",
);
check(
  asignaturasReemplazo([]) === null && asignaturasReemplazo({}) === null,
  "asignaturas []/{} → toda la carga",
);
check(asignaturasReemplazo([M, M])?.join() === M, "asignaturas duplicadas se unifican");
check(asignaturasReemplazo(["no-uuid"])?.length === 0, "asignaturas no válidas → nada");

// Fecha de Chile (servidor en UTC; la app usa la misma fecha que RLS).
check(
  fechaChile(new Date("2026-12-11T02:30:00Z")) === "2026-12-10",
  "fecha Chile verano (UTC−3): 02:30 UTC = día anterior",
);
check(
  fechaChile(new Date("2026-07-01T03:30:00Z")) === "2026-06-30",
  "fecha Chile invierno (UTC−4): 03:30 UTC = día anterior",
);
check(
  fechaChile(new Date("2026-07-01T04:30:00Z")) === "2026-07-01",
  "fecha Chile invierno: 04:30 UTC = mismo día",
);

console.log(
  fallos
    ? `RESULTADO: ${fallos} FALLOS de ${total}`
    : `RESULTADO: OK (${total} pruebas, ${combos} combinaciones)`,
);
process.exit(fallos ? 1 : 0);
