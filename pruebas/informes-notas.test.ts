// Informes de notas: cálculos comparados con los valores que calculó Excel en las planillas del
// establecimiento (archivo local indicado en INFORMES_PLANILLAS; contiene notas reales de estudiantes, por eso
// NO está en el repositorio),
// más casos de asistencia, fecha de corte y asignaturas sin notas.
// Uso: INFORMES_PLANILLAS=<archivo.json> node pruebas/construir.mjs "$PWD" pruebas/informes-notas.test.ts /tmp/in.cjs && node /tmp/in.cjs
import { existsSync, readFileSync } from "node:fs";
import {
  calcularNotas,
  fechaMaximaCorte,
  finDelPeriodo,
  formatoNota,
  formatoPorcentaje,
  nivelOficial,
  rangoDelPeriodo,
  redondear1,
  validarFechaCorte,
  type AsignaturaInforme,
  type NotaRegistrada,
} from "@/lib/informes-notas";
import { calcularAsistenciaAlumno, diasConAsistenciaDelCurso } from "@/lib/asistencia-calculo";
import { aniosConPeriodos, leerConfigInformes, semestresDelAnio } from "@/lib/informes-config";
import { hoyChile, hoyLocal } from "@/lib/informes-fichas";

let fallos = 0;
let pruebas = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  pruebas++;
  if (!ok) {
    fallos++;
    console.log(`FAIL ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  }
};
const igual = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) < 1e-6; // Excel guarda ~10 cifras

const anio = {
  s1: { nombre: "Primer semestre", inicio: "2026-03-01", fin: "2026-07-10" },
  s2: { nombre: "Segundo semestre", inicio: "2026-07-27", fin: "2026-12-18" },
};
const CORTE = "2026-12-18";

// ── 1. Planillas: 16 estudiantes × 2 archivos ─────────────────────────────────────────────
interface Caso {
  alias: string;
  semestre2: {
    notas: number[][];
    excel_promedios: (number | null)[];
    excel_promedio_general: number | null;
  };
  anual: {
    s1: (number | null)[];
    notas_s2: number[][];
    excel_s2: (number | null)[];
    excel_anual: (number | null)[];
    excel_promedio_s1: number | null;
    excel_promedio_s2: number | null;
    excel_promedio_semestres: number | null;
    excel_promedio_general: number | null;
  };
}
const RUTA_PLANILLAS = process.env.INFORMES_PLANILLAS;
if (!RUTA_PLANILLAS || !existsSync(RUTA_PLANILLAS)) {
  console.log(
    "OMITIDA planillas: define INFORMES_PLANILLAS con el archivo de comparación (fuera del repositorio).",
  );
} else {
  const fx = JSON.parse(readFileSync(RUTA_PLANILLAS, "utf8")) as {
    asignaturas: string[];
    casos: Caso[];
  };
  const asignaturas: AsignaturaInforme[] = [
    ...fx.asignaturas.map((nombre, i) => ({ id: `a${i}`, nombre, orden: i })),
    { id: "orient", nombre: "Orientación", orden: 99 },
  ];
  const notasSemestre = (matriz: number[][], primerDia: string): NotaRegistrada[] =>
    matriz.flatMap((lista, i) =>
      lista.map((nota, k) => ({
        asignatura_id: `a${i}`,
        nota,
        ponderacion: 1,
        fecha: primerDia.slice(0, 8) + String(1 + k).padStart(2, "0"),
      })),
    );

  let difS2 = 0;
  let difAnual = 0;
  for (const c of fx.casos) {
    // Segundo semestre (archivo «NOTAS CUARTO 2 semestre»)
    const s2 = calcularNotas(
      "s2",
      asignaturas,
      notasSemestre(c.semestre2.notas, "2026-09-01"),
      anio,
      CORTE,
    );
    c.semestre2.excel_promedios.forEach((esperado, i) => {
      if (!igual(s2.filas[i].promedio, esperado)) difS2++;
    });
    if (!igual(s2.promedioGeneral, c.semestre2.excel_promedio_general)) difS2++;
    // Notas mostradas en el mismo orden que la planilla
    c.semestre2.notas.forEach((lista, i) => {
      if (JSON.stringify(s2.filas[i].notas) !== JSON.stringify(lista)) difS2++;
    });

    // Anual (archivo «Cuarto Básico anual»): el 1er semestre de la planilla es un promedio ya
    // calculado; se registra como una nota única del primer semestre.
    const notas: NotaRegistrada[] = [
      ...c.anual.s1.flatMap((v, i) =>
        v === null
          ? []
          : [{ asignatura_id: `a${i}`, nota: v, ponderacion: 1, fecha: "2026-05-01" }],
      ),
      ...notasSemestre(c.anual.notas_s2, "2026-09-01"),
    ];
    const an = calcularNotas("anual", asignaturas, notas, anio, CORTE);
    c.anual.excel_anual.forEach((esperado, i) => {
      if (!igual(an.filas[i].anual, esperado)) difAnual++;
      if (!igual(an.filas[i].s2, c.anual.excel_s2[i])) difAnual++;
    });
    if (!igual(an.promedioSemestre1, c.anual.excel_promedio_s1)) difAnual++;
    if (!igual(an.promedioSemestre2, c.anual.excel_promedio_s2)) difAnual++;
    if (!igual(an.promedioSemestresAnual, c.anual.excel_promedio_semestres)) difAnual++;
    if (!igual(an.promedioGeneral, c.anual.excel_promedio_general)) difAnual++;
  }
  caso(
    "Planilla 2° semestre: 16 fichas idénticas a Excel (promedios, general y notas)",
    difS2 === 0,
    `${difS2} diferencias`,
  );
  caso(
    "Planilla anual: 16 fichas idénticas a Excel (S2, anual, promedio por semestre, general)",
    difAnual === 0,
    `${difAnual} diferencias`,
  );
  console.log(
    `PASS planillas: ${fx.casos.length} estudiantes × 2 archivos comparados con los valores de Excel`,
  );
}

// ── 2. Reglas de la ficha ────────────────────────────────────────────────────────────────
const n = (asig: string, nota: number, fecha: string, ponderacion = 1): NotaRegistrada => ({
  asignatura_id: asig,
  nota,
  fecha,
  ponderacion,
});
const asigs: AsignaturaInforme[] = [
  { id: "len", nombre: "Lenguaje", orden: 1 },
  { id: "mat", nombre: "Matemáticas", orden: 2 },
  { id: "cie", nombre: "Ciencias", orden: 3 },
  { id: "ori", nombre: "Orientación", orden: 4 },
  { id: "rel", nombre: "Religión", orden: 5 },
];
const notasX = [
  n("len", 6.0, "2026-04-10"),
  n("len", 5.0, "2026-05-10", 2), // ponderado: (6+10)/3
  n("mat", 4.0, "2026-04-10"),
  n("len", 7.0, "2026-09-10"),
  n("mat", 3.0, "2026-09-10"),
  n("mat", 5.0, "2026-12-15"),
  n("ori", 7.0, "2026-04-10"), // aunque tenga número, Orientación no se promedia
  n("len", 2.0, "2026-07-20"), // vacaciones: fuera de ambos semestres
];
const s1 = calcularNotas("s1", asigs, notasX, anio, CORTE);
caso("S1: promedio ponderado como el sistema", igual(s1.filas[0].promedio, 16 / 3));
caso(
  "S1: no incluye notas del 2° semestre",
  s1.filas[1].notas.length === 1 && igual(s1.filas[1].promedio, 4),
);
caso(
  "Asignatura sin notas: vacía y fuera del promedio general",
  s1.filas[2].promedio === null && igual(s1.promedioGeneral, (16 / 3 + 4) / 2),
);
caso(
  "Orientación y Religión: conceptuales, sin cálculo",
  s1.filas[3].conceptual && s1.filas[3].promedio === null && s1.filas[4].conceptual,
);
caso("Notas fuera de ambos semestres: se informan y no se usan", s1.notasFueraDeSemestre === 1);
caso("Mínimo 8 columnas de notas", s1.columnasNotas === 8);

const corte = calcularNotas("s2", asigs, notasX, anio, "2026-12-09");
caso(
  "Fecha de corte: excluye notas posteriores",
  corte.filas[1].notas.length === 1 && igual(corte.filas[1].promedio, 3),
);
const anualSinS2 = calcularNotas("anual", asigs, notasX, anio, "2026-08-01");
caso(
  "Anual con solo el 1er semestre: el anual es ese promedio",
  igual(anualSinS2.filas[0].anual, 16 / 3) && anualSinS2.filas[0].s2 === null,
);

// Redondeo y formatos
caso(
  "Redondeo decimal 0,05 hacia arriba (6,35 → 6,4; 6,45 → 6,5; 6,44 → 6,4)",
  redondear1(6.35) === 6.4 && redondear1(6.45) === 6.5 && redondear1(6.44) === 6.4,
);
caso(
  "Formato de nota con coma",
  formatoNota(6.638833333) === "6,6" && formatoNota(4) === "4,0" && formatoNota(null) === "",
);
caso(
  "Formato de porcentaje entero (94,4 % → 94 %; 51,5 % → 52 %)",
  formatoPorcentaje(94.4) === "94%" &&
    formatoPorcentaje(51.5) === "52%" &&
    formatoPorcentaje(null) === "—",
);
caso(
  "Nivel oficial del curso",
  nivelOficial("4° Básico") === "4° AÑO DE ENSEÑANZA BÁSICA" &&
    nivelOficial("2° Medio") === "2° AÑO DE ENSEÑANZA MEDIA" &&
    nivelOficial("Kínder") === "KÍNDER",
);

// Fecha de corte según cierre oficial del período (caso real: hoy 14-12-2026, cierre S2 15-12-2026)
const anioCierre15 = {
  s1: { nombre: "Semestre 1", inicio: "2026-03-01", fin: "2026-07-15" },
  s2: { nombre: "Semestre 2", inicio: "2026-08-01", fin: "2026-12-15" },
};
caso(
  "Fin del período: S1 usa fin S1; S2 y anual usan fin S2",
  finDelPeriodo("s1", anioCierre15) === "2026-07-15" &&
    finDelPeriodo("s2", anioCierre15) === "2026-12-15" &&
    finDelPeriodo("anual", anioCierre15) === "2026-12-15",
);
caso(
  "Tope máximo de corte: permite 15-12-2026 en S2 y anual estando a 14-12-2026",
  fechaMaximaCorte("s2", anioCierre15, "2026-12-14") === "2026-12-15" &&
    fechaMaximaCorte("anual", anioCierre15, "2026-12-14") === "2026-12-15" &&
    fechaMaximaCorte("s1", anioCierre15, "2026-12-14") === "2026-12-14" &&
    fechaMaximaCorte("s1", anioCierre15, "2026-07-14") === "2026-07-15",
);
caso(
  "Validación de corte: acepta 15-12-2026 para S2 y anual; rechaza 16-12-2026 y fechas previas al período",
  validarFechaCorte("2026-12-15", "s2", anioCierre15, "2026-12-14") === null &&
    validarFechaCorte("2026-12-15", "anual", anioCierre15, "2026-12-14") === null &&
    validarFechaCorte("2026-12-16", "s2", anioCierre15, "2026-12-14") !== null &&
    validarFechaCorte("2026-12-16", "anual", anioCierre15, "2026-12-14") !== null &&
    validarFechaCorte("2026-07-31", "s2", anioCierre15, "2026-12-14") !== null &&
    validarFechaCorte("2026-12-15", "s1", anioCierre15, "2026-12-14") !== null,
);
caso(
  "Rango del período con corte 15-12-2026 incluye el cierre administrativo completo",
  JSON.stringify(rangoDelPeriodo("s2", anioCierre15, "2026-12-15")) ===
    JSON.stringify({ desde: "2026-08-01", hasta: "2026-12-15" }) &&
    JSON.stringify(rangoDelPeriodo("anual", anioCierre15, "2026-12-15")) ===
      JSON.stringify({ desde: "2026-03-01", hasta: "2026-12-15" }),
);

// Ordenamiento por descripcion cuando las notas comparten fecha administrativa y created_at
const mismoTs = "2026-12-09T19:47:09.450519+00:00";
const notasMismaFechaDesordenadas: NotaRegistrada[] = [
  { asignatura_id: "len", nota: 5.7, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 10 · 2º semestre (importada)", created_at: mismoTs },
  { asignatura_id: "len", nota: 6.5, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 3 · 2º semestre (importada)", created_at: mismoTs },
  { asignatura_id: "len", nota: 7.0, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre (importada)", created_at: mismoTs },
  { asignatura_id: "len", nota: 5.8, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 5 · 2º semestre (importada)", created_at: mismoTs },
  { asignatura_id: "len", nota: 6.8, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 2 · 2º semestre (importada)", created_at: mismoTs },
  { asignatura_id: "len", nota: 6.3, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 4 · 2º semestre (importada)", created_at: mismoTs },
];
const s2Ordenado = calcularNotas("s2", asigs, notasMismaFechaDesordenadas, anioCierre15, "2026-12-15");
caso(
  "Ordenamiento natural por descripcion: Nota 1, Nota 2, ..., Nota 10 con misma fecha y created_at",
  JSON.stringify(s2Ordenado.filas[0].notas) === JSON.stringify([7.0, 6.8, 6.5, 6.3, 5.8, 5.7]),
  JSON.stringify(s2Ordenado.filas[0].notas),
);
const s2Corte14 = calcularNotas("s2", asigs, notasMismaFechaDesordenadas, anioCierre15, "2026-12-14");
caso(
  "Corte 14-12-2026 excluye notas del 15-12-2026; corte 15-12-2026 las incluye",
  s2Corte14.filas[0].notas.length === 0 && s2Ordenado.filas[0].notas.length === 6,
);

// Zona horaria de Chile (America/Santiago): verano UTC-3 e invierno UTC-4 sin desfases UTC
caso(
  "Fecha de Chile (verano UTC-3): 2026-12-15T01:30Z es 2026-12-14 y 2026-12-15T03:05Z es 2026-12-15",
  hoyChile(new Date("2026-12-15T01:30:00Z")) === "2026-12-14" &&
    hoyChile(new Date("2026-12-15T03:05:00Z")) === "2026-12-15" &&
    hoyLocal(new Date("2026-12-15T01:30:00Z")) === "2026-12-14",
);
caso(
  "Fecha de Chile (invierno UTC-4): 2026-07-16T03:30Z es 2026-07-15 y 2026-07-16T04:05Z es 2026-07-16",
  hoyChile(new Date("2026-07-16T03:30:00Z")) === "2026-07-15" &&
    hoyChile(new Date("2026-07-16T04:05:00Z")) === "2026-07-16",
);

// ── 3. Asistencia ────────────────────────────────────────────────────────────────────────
const r = (alumno_id: string, fecha: string, estado: string) => ({ alumno_id, fecha, estado });
const curso = [
  r("a", "2026-03-02", "presente"),
  r("a", "2026-03-03", "atrasado"),
  r("a", "2026-03-04", "ausente"),
  r("a", "2026-03-05", "justificado"),
  r("b", "2026-03-06", "presente"), // a sin registro el 6
  r("a", "2026-03-09", "presente"),
  r("b", "2026-09-01", "presente"),
];
const dias = diasConAsistenciaDelCurso(curso);
const deA = curso.filter((x) => x.alumno_id === "a");
const t = calcularAsistenciaAlumno(
  dias,
  deA,
  { desde: "2026-03-01", hasta: "2026-07-10" },
  null,
  null,
);
caso(
  "Asistencia: presente+atrasado asisten; ausente, justificado y sin registro no",
  t.diasLectivos === 6 &&
    t.asistencias === 3 &&
    t.inasistencias === 3 &&
    t.sinRegistro === 1 &&
    igual(t.porcentaje, 50),
);
const ingreso = calcularAsistenciaAlumno(
  dias,
  deA,
  { desde: "2026-03-01", hasta: "2026-07-10" },
  "2026-03-05",
  null,
);
caso(
  "Asistencia: días antes del ingreso no cuentan (salvo registro propio)",
  ingreso.diasLectivos === 6 && ingreso.sinRegistro === 1,
);
const ingresoTardio = calcularAsistenciaAlumno(
  dias,
  [],
  { desde: "2026-03-01", hasta: "2026-07-10" },
  "2026-03-07",
  null,
);
caso(
  "Asistencia: estudiante que ingresó después del último día del período",
  ingresoTardio.diasLectivos === 1 && ingresoTardio.porcentaje === 0,
);
const retiro = calcularAsistenciaAlumno(
  dias,
  deA,
  { desde: "2026-03-01", hasta: "2026-07-10" },
  null,
  "2026-03-06T10:00:00Z",
);
caso(
  "Asistencia: día del curso posterior al retiro sin registro no cuenta",
  retiro.diasLectivos === 5 && retiro.sinRegistro === 0,
);
const conCorte = calcularAsistenciaAlumno(
  dias,
  deA,
  { desde: "2026-03-01", hasta: "2026-03-04" },
  null,
  null,
);
caso(
  "Asistencia: fecha de corte excluye días posteriores",
  conCorte.diasLectivos === 3 && igual(conCorte.porcentaje, (2 / 3) * 100),
);
const vacio = calcularAsistenciaAlumno(
  dias,
  deA,
  { desde: "2026-10-01", hasta: "2026-10-31" },
  null,
  null,
);
caso(
  "Asistencia: sin días lectivos → porcentaje vacío",
  vacio.diasLectivos === 0 && vacio.porcentaje === null,
);

// ── 4. Configuración ─────────────────────────────────────────────────────────────────────
const cfg = leerConfigInformes({ informes: { rbd: "07459-4", provincia: "OSORNO" }, otro: 1 });
caso(
  "Config: lee informes y completa vacíos",
  cfg.rbd === "07459-4" && cfg.provincia === "OSORNO" && cfg.comuna === "",
);
caso(
  "Config: valor inválido en un campo → ese campo vacío",
  leerConfigInformes({ informes: { rbd: 5, comuna: "PUYEHUE" } }).rbd === "" &&
    leerConfigInformes({ informes: { rbd: 5, comuna: "PUYEHUE" } }).comuna === "PUYEHUE",
);
caso("Config: sin config → vacía", leerConfigInformes(null).rbd === "");

const periodos = [
  { nombre: "Segundo semestre", inicio: "2026-07-27", fin: "2026-12-18" },
  { nombre: "Primer semestre", inicio: "2026-03-01", fin: "2026-07-10" },
  { nombre: "1° semestre", inicio: "2025-03-03", fin: "2025-07-04" },
];
const sem = semestresDelAnio(periodos, 2026);
caso(
  "Semestres: dos períodos del año → 1° y 2° por fecha",
  sem.ok && sem.anio.s1.inicio === "2026-03-01" && sem.anio.s2.fin === "2026-12-18",
);
caso(
  "Semestres: año con un solo período → motivo, sin adivinar",
  !semestresDelAnio(periodos, 2025).ok,
);
caso("Semestres: año sin períodos → motivo", !semestresDelAnio(periodos, 2024).ok);
const tri = [
  { nombre: "Trimestre 1", inicio: "2026-03-01", fin: "2026-05-30" },
  { nombre: "1er semestre", inicio: "2026-03-01", fin: "2026-07-10" },
  { nombre: "Segundo Semestre", inicio: "2026-07-27", fin: "2026-12-18" },
];
const semTri = semestresDelAnio(tri, 2026);
caso(
  "Semestres: con más períodos se eligen por nombre",
  semTri.ok &&
    semTri.anio.s1.nombre === "1er semestre" &&
    semTri.anio.s2.nombre === "Segundo Semestre",
);
caso(
  "Semestres: fechas superpuestas → motivo",
  !semestresDelAnio(
    [
      { nombre: "a", inicio: "2026-03-01", fin: "2026-08-01" },
      { nombre: "b", inicio: "2026-07-27", fin: "2026-12-18" },
    ],
    2026,
  ).ok,
);
caso(
  "Semestres: nombres con año («1° Semestre 2026», «2do semestre 2026»)",
  (() => {
    const x = semestresDelAnio(
      [
        { nombre: "Recuperación", inicio: "2026-12-20", fin: "2026-12-30" },
        { nombre: "1° Semestre 2026", inicio: "2026-03-01", fin: "2026-07-10" },
        { nombre: "2do semestre 2026", inicio: "2026-07-27", fin: "2026-12-18" },
      ],
      2026,
    );
    return x.ok && x.anio.s1.nombre.startsWith("1°") && x.anio.s2.nombre.startsWith("2do");
  })(),
);
caso(
  "Años con períodos (más reciente primero)",
  JSON.stringify(aniosConPeriodos(periodos)) === "[2026,2025]",
);

console.log(`${pruebas - fallos}/${pruebas} comprobaciones correctas`);
console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
