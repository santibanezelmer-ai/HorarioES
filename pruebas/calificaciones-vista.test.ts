// Planilla de Calificaciones: separación por semestre, resumen anual y navegación por grupos.
// Comprueba que los promedios son los mismos que ya calculaba HorarioES (columna «Promedio» de la
// planilla e «Informes de notas»). Datos sintéticos.
// Uso: node pruebas/construir.mjs "$PWD" pruebas/calificaciones-vista.test.ts /tmp/cv.cjs && node /tmp/cv.cjs
import {
  ajustarInicio,
  formatoPromedio,
  inicioDelGrupo,
  promedioPlanilla,
  rangoEvaluaciones,
  resumenAnualAlumno,
  separarPorPeriodo,
  vistaDeFecha,
  vistaInicial,
  type EvaluacionVista,
} from "@/lib/calificaciones-vista";
import { calcularNotas, redondear1, type NotaRegistrada } from "@/lib/informes-notas";
import type { AnioEscolar } from "@/lib/informes-config";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

const anio: AnioEscolar = {
  s1: { nombre: "Primer semestre", inicio: "2026-03-02", fin: "2026-06-26" },
  s2: { nombre: "Segundo semestre", inicio: "2026-07-13", fin: "2026-12-11" },
};

// Generador determinista (sin Math.random) para comparar fórmulas con muchos casos.
let semilla = 12345;
const azar = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
const fechas = [
  "2025-11-20",
  "2026-03-02",
  "2026-04-10",
  "2026-06-26",
  "2026-07-01",
  "2026-07-13",
  "2026-09-30",
  "2026-12-11",
  "2026-12-20",
];
const alumnos = ["a1", "a2", "a3", "a4"];
function evaluacionesAzar(n: number): EvaluacionVista[] {
  const evs: EvaluacionVista[] = [];
  for (let i = 0; i < n; i++) {
    const notas: EvaluacionVista["notas"] = {};
    for (const a of alumnos) {
      if (azar() < 0.8) notas[a] = { nota: Math.round((1 + azar() * 6) * 10) / 10 };
    }
    evs.push({
      key: `e${i}`,
      fecha: fechas[Math.floor(azar() * fechas.length)],
      ponderacion: [1, 1, 2, 0.5, 1.5][Math.floor(azar() * 5)],
      notas,
    });
  }
  return evs.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// ── Separación por semestre ────────────────────────────────────────────────────────────────────
{
  const evs = [
    "2026-03-02",
    "2026-06-26",
    "2026-07-01",
    "2026-07-13",
    "2026-12-11",
    "2025-11-20",
    "2026-12-20",
  ].map((fecha, i) => ({ key: `k${i}`, fecha, ponderacion: 1, notas: {} }));
  const p = separarPorPeriodo(evs, anio);
  caso(
    "S1 incluye inicio y fin del semestre",
    p.s1.map((e) => e.fecha).join() === "2026-03-02,2026-06-26",
  );
  caso(
    "S2 incluye inicio y fin del semestre",
    p.s2.map((e) => e.fecha).join() === "2026-07-13,2026-12-11",
  );
  caso(
    "Vacaciones, otro año y después del cierre quedan fuera",
    p.fuera.map((e) => e.fecha).join() === "2026-07-01,2025-11-20,2026-12-20",
  );
  caso(
    "Ninguna evaluación se pierde ni se duplica",
    p.s1.length + p.s2.length + p.fuera.length === evs.length,
  );
  caso(
    "vistaDeFecha",
    vistaDeFecha("2026-05-01", anio) === "s1" &&
      vistaDeFecha("2026-08-01", anio) === "s2" &&
      vistaDeFecha("2026-07-05", anio) === "fuera",
  );
  caso(
    "Vista inicial: semestre en curso",
    vistaInicial("2026-04-01", anio) === "s1" && vistaInicial("2026-09-01", anio) === "s2",
  );
  caso(
    "Vista inicial: vacaciones de invierno → S1; tras el año → S2",
    vistaInicial("2026-07-05", anio) === "s1" && vistaInicial("2026-12-30", anio) === "s2",
  );
}

// ── Promedio de la planilla: mismo promedio ponderado de siempre, redondeado con redondear1 ────────
// Regla: desde ,x5 sube (6,65 a 6,69 → 6,7; 6,64 → 6,6). Antes se usaba toFixed(1), que por coma
// flotante podía bajar un ,x5 (p. ej. 5,9 · 7,0 · 7,0 · 6,7 = 6,6499999… → «6,6»).
function promedioEsperado(evaluaciones: EvaluacionVista[], alumnoId: string) {
  let sum = 0,
    w = 0;
  evaluaciones.forEach((ev) => {
    const n = ev.notas[alumnoId];
    if (!n) return;
    sum += Number(n.nota) * ev.ponderacion;
    w += ev.ponderacion;
  });
  return w ? redondear1(sum / w).toFixed(1) : "—";
}
const planilla = (notas: number[], pond: number[] = notas.map(() => 1)): EvaluacionVista[] =>
  notas.map((n, i) => ({
    key: `e${i}`,
    descripcion: `E${i}`,
    fecha: "2026-09-01",
    ponderacion: pond[i],
    notas: { a1: { id: `n${i}`, alumno_id: "a1", nota: n } },
  })) as unknown as EvaluacionVista[];
{
  let distintos = 0;
  for (let r = 0; r < 300; r++) {
    const evs = evaluacionesAzar(1 + Math.floor(azar() * 14));
    const p = separarPorPeriodo(evs, anio);
    for (const a of alumnos) {
      if (promedioPlanilla(evs, a) !== promedioEsperado(evs, a)) distintos++;
      for (const lista of [p.s1, p.s2, p.fuera]) {
        if (promedioPlanilla(lista, a) !== promedioEsperado(lista, a)) distintos++;
      }
    }
  }
  caso(
    "Promedio de planilla = promedio ponderado redondeado con redondear1 (300 planillas)",
    distintos === 0,
    `${distintos} distintos`,
  );
  caso("Promedio sin notas → «—»", promedioPlanilla([], "a1") === "—");
  caso(
    "5,9 · 7,0 · 7,0 · 6,7 (= 6,65) → 6,7 (toFixed daba 6,6)",
    promedioPlanilla(planilla([5.9, 7, 7, 6.7]), "a1") === "6.7",
  );
  caso("6,6 · 6,7 (= 6,65) → 6,7", promedioPlanilla(planilla([6.6, 6.7]), "a1") === "6.7");
  caso(
    "6,6 · 6,7 · 6,7 (= 6,666…) → 6,7",
    promedioPlanilla(planilla([6.6, 6.7, 6.7]), "a1") === "6.7",
  );
  caso(
    "6,6 · 6,7 · 6,7 · 6,7 · 6,8 (= 6,7) → 6,7",
    promedioPlanilla(planilla([6.6, 6.7, 6.7, 6.7, 6.8]), "a1") === "6.7",
  );
  caso(
    "6,6 · 6,6 · 6,6 · 6,7 · 6,7 (= 6,64) → 6,6",
    promedioPlanilla(planilla([6.6, 6.6, 6.6, 6.7, 6.7]), "a1") === "6.6",
  );
  caso("3,9 · 4,0 (= 3,95) → 4,0", promedioPlanilla(planilla([3.9, 4.0]), "a1") === "4.0");
  caso(
    "Ponderado: 6,6 x1 · 6,7 x1 · 6,7 x2 (= 6,675) → 6,7",
    promedioPlanilla(planilla([6.6, 6.7, 6.7], [1, 1, 2]), "a1") === "6.7",
  );
  {
    // Todo promedio exacto de 6,65 a 6,69 sube a 6,7; de 6,60 a 6,64 queda en 6,6.
    let mal = 0;
    for (let c = 660; c <= 669; c++) {
      const esperado = c >= 665 ? "6.7" : "6.6";
      if (formatoPromedio(c / 100) !== esperado) mal++;
    }
    caso("6,60–6,64 → 6,6 y 6,65–6,69 → 6,7", mal === 0, `${mal} mal`);
  }
}

// ── Vista anual: mismas cifras que «Informes de notas» (calcularNotas, período anual) ──────────
{
  let distintos = 0;
  let comparados = 0;
  for (let r = 0; r < 300; r++) {
    const evs = evaluacionesAzar(1 + Math.floor(azar() * 14));
    const p = separarPorPeriodo(evs, anio);
    for (const a of alumnos) {
      const notas: NotaRegistrada[] = evs
        .filter((e) => e.notas[a])
        .map((e) => ({
          asignatura_id: "mat",
          nota: e.notas[a].nota,
          ponderacion: e.ponderacion,
          fecha: e.fecha,
        }));
      const informe = calcularNotas(
        "anual",
        [{ id: "mat", nombre: "Matemática", orden: 1 }],
        notas,
        anio,
        anio.s2.fin,
      );
      const f = informe.filas[0];
      const r2 = resumenAnualAlumno(p, a);
      comparados++;
      const igual = (x: number | null, y: number | null) =>
        x === null ? y === null : y !== null && Math.abs(x - y) < 1e-12;
      if (!igual(r2.s1, f.s1) || !igual(r2.s2, f.s2) || !igual(r2.anual, f.anual)) distintos++;
    }
  }
  caso(
    `Resumen anual = Informes de notas (${comparados} estudiantes)`,
    distintos === 0,
    `${distintos} distintos`,
  );

  const p = separarPorPeriodo(
    [
      { key: "a", fecha: "2026-04-01", ponderacion: 1, notas: { x: { nota: 6.0 } } },
      { key: "b", fecha: "2026-05-01", ponderacion: 2, notas: { x: { nota: 4.5 } } },
      { key: "c", fecha: "2026-08-01", ponderacion: 1, notas: { x: { nota: 7.0 } } },
    ],
    anio,
  );
  const r = resumenAnualAlumno(p, "x");
  caso("S1 ponderado (6×1 + 4,5×2)/3 = 5,0", formatoPromedio(r.s1) === "5.0");
  caso(
    "Anual = promedio de semestres sin redondear (5,0 + 7,0)/2 = 6,0",
    formatoPromedio(r.anual) === "6.0",
  );
  const soloS2 = resumenAnualAlumno(
    separarPorPeriodo(
      [{ key: "c", fecha: "2026-08-01", ponderacion: 1, notas: { x: { nota: 5.5 } } }],
      anio,
    ),
    "x",
  );
  caso(
    "Sin notas en S1: anual = S2",
    soloS2.s1 === null &&
      formatoPromedio(soloS2.anual) === "5.5" &&
      formatoPromedio(soloS2.s1) === "—",
  );
  caso(
    "Redondeo de informes: 6,35 → 6.4",
    formatoPromedio(6.35) === "6.4" && formatoPromedio(3.95) === "4.0",
  );
}

// ── Navegación por grupos de evaluaciones ─────────────────────────────────────────────────────
{
  caso("1–5 de 12", rangoEvaluaciones(0, 12, 5).etiqueta === "Evaluaciones 1–5 de 12");
  const g2 = rangoEvaluaciones(5, 12, 5);
  caso(
    "6–10 de 12, con anterior y siguiente",
    g2.etiqueta === "Evaluaciones 6–10 de 12" && g2.hayAnterior && g2.haySiguiente,
  );
  const g3 = rangoEvaluaciones(10, 12, 5);
  caso(
    "Último grupo 11–12 de 12, sin siguiente",
    g3.etiqueta === "Evaluaciones 11–12 de 12" && g3.fin === 12 && !g3.haySiguiente,
  );
  caso(
    "Un solo grupo: sin anterior ni siguiente",
    (() => {
      const r = rangoEvaluaciones(0, 4, 5);
      return r.etiqueta === "Evaluaciones 1–4 de 4" && !r.hayAnterior && !r.haySiguiente;
    })(),
  );
  caso("Una evaluación", rangoEvaluaciones(0, 1, 5).etiqueta === "Evaluación 1 de 1");
  caso(
    "Grupo final de una evaluación",
    rangoEvaluaciones(10, 11, 5).etiqueta === "Evaluación 11 de 11",
  );
  caso("Sin evaluaciones", rangoEvaluaciones(0, 0, 5).etiqueta === "Sin evaluaciones");
  caso(
    "Tras eliminar, el inicio vuelve al último grupo válido",
    ajustarInicio(10, 10, 5) === 5 && ajustarInicio(15, 3, 5) === 0,
  );
  caso(
    "Inicio negativo o desalineado se corrige",
    ajustarInicio(-5, 12, 5) === 0 && ajustarInicio(7, 12, 5) === 5,
  );
  caso(
    "Cambio de ancho 5 → 2: el grupo se realinea",
    rangoEvaluaciones(5, 12, 2).etiqueta === "Evaluaciones 5–6 de 12",
  );
  caso(
    "Grupo de la evaluación recién guardada",
    inicioDelGrupo(7, 5) === 5 && inicioDelGrupo(0, 5) === 0 && inicioDelGrupo(-1, 5) === 0,
  );
  // Recorrer todos los grupos cubre cada evaluación exactamente una vez.
  let cubiertas = 0;
  for (let i = 0; i < 12; i += 5)
    cubiertas += rangoEvaluaciones(i, 12, 5).fin - rangoEvaluaciones(i, 12, 5).inicio;
  caso("Los grupos cubren las 12 evaluaciones sin repetir", cubiertas === 12);
}

console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTODO OK");
process.exit(fallos ? 1 : 0);
