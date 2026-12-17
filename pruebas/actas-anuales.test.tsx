// Pruebas unitarias e integración de «Actas Anuales» (1° a 8° Básico):
//   · Filtro de cursos básicos y permisos RBAC (individual y multi-curso).
//   · Asistencia por días efectivamente matriculados y detección de registro incompleto.
//   · Reglas Decreto 67 (Art. 10 y 11): sin reprobación automática; casos especiales o incompletos
//     quedan como «Pendiente de revisión».
//   · Generación PDF (A4 horizontal) y exportación Excel (.xlsx multi-hoja).
// Uso: node pruebas/construir-esm.mjs pruebas/actas-anuales.test.tsx
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import * as XLSX from "xlsx";
import {
  calcularSituacionFinal,
  construirActaAnual,
  cursosBasicosPermitidos,
  dividirApellidos,
  esCursoBasico,
  evaluarAsistenciaActa,
  validarCursosActa,
} from "@/lib/actas-anuales";
import { construirWorkbookActas } from "@/lib/actas-anuales-excel";
import { DocumentoActasAnuales } from "@/components/informes/ActaAnualPdf";
import type { AlumnoInforme } from "@/lib/informes-datos";
import type { AsignaturaInforme, NotaRegistrada } from "@/lib/informes-notas";
import type { AppRole } from "@/lib/roles";

let fallos = 0;
let pruebas = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  pruebas++;
  if (!ok) {
    fallos++;
    console.log(`FAIL ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  } else {
    console.log(`PASS ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  }
};
const igual = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) < 1e-6;

// ── 1. Filtro 1° a 8° Básico y RBAC ───────────────────────────────────────────────────────
const cursos = [
  { id: "k", nombre: "Kinder NT2", prof_jefe_id: "doc-k" },
  { id: "c8", nombre: "8° Básico", prof_jefe_id: "doc-8" },
  { id: "c1", nombre: "1° Básico", prof_jefe_id: "doc-1" },
  { id: "c4", nombre: "4° Básico", prof_jefe_id: "doc-4" },
  { id: "op", nombre: "OPCIÓN 4 - 1° Ciclo", prof_jefe_id: null },
  { id: "tl", nombre: "Taller Laboral", prof_jefe_id: null },
  { id: "m1", nombre: "1° Medio", prof_jefe_id: "doc-m1" },
];

caso(
  "Reconoce cursos de 1° a 8° Básico y excluye prebásica, media y talleres",
  esCursoBasico("1° Básico") &&
    esCursoBasico("4° Básico") &&
    esCursoBasico("8° Básico") &&
    !esCursoBasico("Kinder NT2") &&
    !esCursoBasico("1° Medio") &&
    !esCursoBasico("OPCIÓN 4 - 1° Ciclo") &&
    !esCursoBasico("Taller Laboral"),
);

const basicosAdmin = cursosBasicosPermitidos(["admin"], null, cursos);
caso(
  "Admin/Dirección/UTP ven solo 1°–8° Básico ordenados de 1° a 8°",
  basicosAdmin.map((c) => c.id).join(",") === "c1,c4,c8" &&
    cursosBasicosPermitidos(["direccion"], null, cursos).length === 3 &&
    cursosBasicosPermitidos(["utp"], null, cursos).length === 3,
);

caso(
  "Docente profesor jefe ve únicamente su curso básico",
  cursosBasicosPermitidos(["docente"], "doc-4", cursos)
    .map((c) => c.id)
    .join(",") === "c4" &&
    cursosBasicosPermitidos(["docente"], "doc-k", cursos).length === 0,
);

caso(
  "Roles sin permiso (apoderado, inspectoría, viewer) no ven cursos",
  (["apoderado", "inspectoria", "viewer"] as AppRole[]).every(
    (r) => cursosBasicosPermitidos([r], "doc-4", cursos).length === 0,
  ),
);

caso(
  "Validación multi-curso permite lote a gestión y bloquea cursos ajenos a docente",
  validarCursosActa(["utp"], null, cursos, ["c1", "c4", "c8"]).ok &&
    !validarCursosActa(["docente"], "doc-4", cursos, ["c4", "c8"]).ok &&
    validarCursosActa(["docente"], "doc-4", cursos, ["c4"]).ok &&
    !validarCursosActa(["admin"], null, cursos, []).ok,
);

// ── 2. División de apellidos compuestos ───────────────────────────────────────────────────
const ap1 = dividirApellidos("Raimil del Río");
const ap2 = dividirApellidos("González Villarroel");
const ap3 = dividirApellidos("de la Cruz Soto");
caso(
  "Divide apellidos respetando partículas compuestas (del Río, de la Cruz)",
  ap1.paterno === "Raimil" &&
    ap1.materno === "del Río" &&
    ap2.paterno === "González" &&
    ap2.materno === "Villarroel" &&
    ap3.paterno === "de la Cruz" &&
    ap3.materno === "Soto",
);

// ── 3. Asistencia por días matriculados y cobertura de registros ──────────────────────────
const dias10 = new Set([
  "2026-03-02",
  "2026-03-03",
  "2026-03-04",
  "2026-03-05",
  "2026-03-06",
  "2026-08-03",
  "2026-08-04",
  "2026-08-05",
  "2026-08-06",
  "2026-08-07",
]);
const rangoAnual = { desde: "2026-03-01", hasta: "2026-12-15" };

// Estudiante que ingresó en agosto: solo cuentan sus 5 días matriculados
const asistTardioCompleto = evaluarAsistenciaActa(
  dias10,
  [
    { alumno_id: "t1", fecha: "2026-08-03", estado: "presente" },
    { alumno_id: "t1", fecha: "2026-08-04", estado: "presente" },
    { alumno_id: "t1", fecha: "2026-08-05", estado: "atrasado" },
    { alumno_id: "t1", fecha: "2026-08-06", estado: "presente" },
    { alumno_id: "t1", fecha: "2026-08-07", estado: "ausente" },
  ],
  rangoAnual,
  "2026-08-01",
  null,
);
caso(
  "Asistencia: solo considera días lectivos efectivamente matriculados (5 de 10 → 80%)",
  asistTardioCompleto.diasLectivos === 5 &&
    asistTardioCompleto.registrosAsistencia === 5 &&
    asistTardioCompleto.asistenciaCompleta &&
    igual(asistTardioCompleto.asistenciaPct, 80),
);

// Estudiante con cobertura incompleta (1 de 5 días matriculados registrados)
const asistIncompleta = evaluarAsistenciaActa(
  dias10,
  [{ alumno_id: "t2", fecha: "2026-08-07", estado: "presente" }],
  rangoAnual,
  "2026-08-01",
  null,
);
caso(
  "Asistencia incompleta (1/5 días registrados): se marca incompleta y porcentaje null (no 20% falso)",
  asistIncompleta.diasLectivos === 5 &&
    asistIncompleta.registrosAsistencia === 1 &&
    !asistIncompleta.asistenciaCompleta &&
    asistIncompleta.asistenciaPct === null,
);

// ── 4. Situación final conforme a Decreto 67 (SIN reprobación automática) ─────────────────
const baseSit = {
  retiradoEn: null,
  corte: "2026-12-15",
  asignaturasEvaluadas: 10,
  asistenciaPct: 92,
  asistenciaCompleta: true,
  registrosAsistencia: 100,
  diasLectivos: 100,
  asistenciaMinPct: 85,
  faltaSemestreConCursoActivo: false,
};
caso(
  "Decreto 67 Art. 10: 0 reprobadas y asistencia completa ≥ 85% → Promovido",
  calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 0, promedioAnual: 5.5 })
    .situacionFinal === "Promovido",
);
caso(
  "Decreto 67 Art. 10: 1 reprobada con prom ≥ 4,5 o 2 con prom ≥ 5,0 y asist ≥ 85% → Promovido",
  calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 1, promedioAnual: 4.5 })
    .situacionFinal === "Promovido" &&
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 2, promedioAnual: 5.0 })
      .situacionFinal === "Promovido",
);
caso(
  "Decreto 67 Art. 11: casos que no cumplen promoción automática quedan Pendiente de revisión (NUNCA Reprobado automático)",
  [
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 1, promedioAnual: 4.4 }),
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 2, promedioAnual: 4.9 }),
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 3, promedioAnual: 5.2 }),
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 0, promedioAnual: 5.8, asistenciaPct: 72 }),
  ].every((r) => r.situacionFinal === "Pendiente de revisión" && !!r.motivoRevision),
);
caso(
  "Información incompleta o especial (sin notas, asistencia incompleta, falta S1) → Pendiente de revisión; retirado → Retirado",
  calcularSituacionFinal({ ...baseSit, asignaturasEvaluadas: 0, asignaturasReprobadas: 0, promedioAnual: null }).situacionFinal === "Pendiente de revisión" &&
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 0, promedioAnual: 6.0, asistenciaCompleta: false, asistenciaPct: null, registrosAsistencia: 5, diasLectivos: 98 }).situacionFinal === "Pendiente de revisión" &&
    calcularSituacionFinal({ ...baseSit, asignaturasReprobadas: 0, promedioAnual: 6.0, faltaSemestreConCursoActivo: true }).situacionFinal === "Pendiente de revisión" &&
    calcularSituacionFinal({ ...baseSit, retiradoEn: "2026-10-01", asignaturasReprobadas: 0, promedioAnual: 6.0 }).situacionFinal === "Retirado",
);

// ── 5. Construcción de acta anual, PDF horizontal y Excel multi-hoja ──────────────────────
const anio = {
  s1: { nombre: "Semestre 1", inicio: "2026-03-01", fin: "2026-07-15" },
  s2: { nombre: "Semestre 2", inicio: "2026-08-01", fin: "2026-12-15" },
};
const asignaturas: AsignaturaInforme[] = [
  { id: "len", nombre: "Lenguaje", orden: 0 },
  { id: "mat", nombre: "Matemáticas", orden: 1 },
  { id: "lcm", nombre: "lcm", orden: 2 },
  { id: "art", nombre: "Artes", orden: 3 },
  { id: "ori", nombre: "Orientación", orden: 4 },
];
const alumnos: AlumnoInforme[] = [
  { id: "a1", curso_id: "c4", nombres: "Dante Caleb", apellidos: "Damian Dumenes", rut: "25.723.081-3", numero_lista: 1, fecha_ingreso: "2026-03-01", retirado_en: null },
  { id: "a2", curso_id: "c4", nombres: "Nallal Amaral", apellidos: "Calanchie Pérez", rut: "25.352.776-5", numero_lista: 2, fecha_ingreso: "2026-08-01", retirado_en: null },
  { id: "a3", curso_id: "c4", nombres: "Estudiante", apellidos: "Sin Notas", rut: null, numero_lista: 3, fecha_ingreso: "2026-03-01", retirado_en: null },
];
const notasPorAlumno = new Map<string, NotaRegistrada[]>([
  [
    "a1",
    [
      { asignatura_id: "len", nota: 6.0, ponderacion: 1, fecha: "2026-07-15", descripcion: "Nota 1 · 1er semestre" },
      { asignatura_id: "len", nota: 7.0, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
      { asignatura_id: "mat", nota: 6.5, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
      { asignatura_id: "lcm", nota: 6.6, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
      { asignatura_id: "art", nota: 6.4, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
      { asignatura_id: "ori", nota: 7.0, ponderacion: 1, fecha: "2026-12-15", descripcion: "Ignorada por conceptual" },
    ],
  ],
  [
    "a2",
    [
      { asignatura_id: "len", nota: 5.8, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
      { asignatura_id: "lcm", nota: 5.2, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre" },
    ],
  ],
  ["a3", []],
]);
// Asistencia completa para a1 (10/10 presente = 100%); incompleta para a2 (1/5 presente)
const asistenciaPorAlumno = new Map([
  ["a1", [...dias10].map((fecha) => ({ alumno_id: "a1", fecha, estado: "presente" }))],
  ["a2", [{ alumno_id: "a2", fecha: "2026-08-07", estado: "presente" }]],
]);

const config = {
  nombre_oficial: "Escuela Nuevo Porvenir",
  provincia: "Osorno",
  comuna: "Puyehue",
  rbd: "07459-4",
  decreto: "N° 9542 DE 1981",
  direccion: "",
  telefono: "",
};

const acta4 = construirActaAnual({
  anioNumero: 2026,
  anio,
  corte: "2026-12-15",
  emision: "2026-12-14",
  config,
  nombreColegio: "Escuela Nuevo Porvenir",
  cursoId: "c4",
  cursoNombre: "4° Básico",
  profesorJefe: "Helmers Santibáñez",
  asignaturas,
  alumnos,
  notasPorAlumno,
  asistenciaPorAlumno,
  diasCurso: dias10,
});

const dante = acta4.estudiantes[0];
const oriCell = dante.asignaturas.find((x) => x.asignaturaId === "ori");
const nallal = acta4.estudiantes[1];
const sinNotas = acta4.estudiantes[2];

caso(
  "Acta anual: Orientación conceptual sin promedio; sin notas queda Pendiente de revisión",
  oriCell?.conceptual === true &&
    oriCell.anual === null &&
    acta4.estadisticas.promediosPorAsignatura["ori"].anual === null &&
    sinNotas.promedioAnual === null &&
    sinNotas.situacionFinal === "Pendiente de revisión",
);

caso(
  "Acta anual: estudiante completo (Dante) es Promovido; estudiante con asistencia incompleta y sin S1 (Nallal) queda Pendiente de revisión sin distorsionar promedio de asistencia del curso",
  dante.situacionFinal === "Promovido" &&
    nallal.promedioS1 === null &&
    igual(nallal.promedioAnual, 5.5) &&
    !nallal.asistenciaCompleta &&
    nallal.asistenciaPct === null &&
    nallal.situacionFinal === "Pendiente de revisión" &&
    !!nallal.motivoRevision &&
    igual(acta4.estadisticas.asistenciaPromedioCurso, 100) &&
    acta4.estadisticas.conAsistenciaCompleta === 1 &&
    acta4.estadisticas.conAsistenciaIncompleta === 2,
);

const acta5 = construirActaAnual({
  anioNumero: 2026,
  anio,
  corte: "2026-12-15",
  emision: "2026-12-14",
  config,
  nombreColegio: "Escuela Nuevo Porvenir",
  cursoId: "c5",
  cursoNombre: "5° Básico",
  profesorJefe: "Karen Vargas",
  asignaturas,
  alumnos: [alumnos[2]],
  notasPorAlumno: new Map(),
  asistenciaPorAlumno: new Map(),
  diasCurso: new Set(),
});

// PDF A4 horizontal (multi-curso)
const pdfBuf = await renderToBuffer(
  createElement(DocumentoActasAnuales, {
    actas: [acta4, acta5],
    logo: null,
    titulo: "Actas Anuales 2026",
  }) as never,
);
const pdfTxt = pdfBuf.toString("latin1");
const pdfPaginas = (pdfTxt.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
const landscapeA4 = /\/MediaBox\s*\[\s*0\s+0\s+841\.8?9?\d*\s+595\.2?8?\d*\s*\]/.test(pdfTxt);
caso(
  "PDF Actas Anuales: genera 2 páginas A4 horizontal válidas para 2 cursos",
  pdfPaginas === 2 && landscapeA4,
  `${pdfPaginas} páginas, ${pdfBuf.length} bytes`,
);

// Excel (.xlsx) multi-hoja
const wb = construirWorkbookActas(XLSX, [acta4, acta5]);
const hoja4 = XLSX.utils.sheet_to_json<Array<string | number>>(wb.Sheets["4° Básico"], {
  header: 1,
});
const textoHoja4 = JSON.stringify(hoja4);
caso(
  "Excel Actas Anuales: crea hoja Resumen Cursos + hojas por curso con columna de motivo y sin #DIV/0!",
  wb.SheetNames.join(",") === "Resumen Cursos,4° Básico,5° Básico" &&
    !textoHoja4.includes("#DIV/0!") &&
    textoHoja4.includes("Observación / Motivo de revisión") &&
    textoHoja4.includes("Pendiente de revisión") &&
    textoHoja4.includes("PROMEDIO DEL CURSO"),
  wb.SheetNames.join(", "),
);

// Exclusión de bloques horarios no calificables («Lectura», «Taller jec», «Taller ...»)
const actaSinBloques = construirActaAnual({
  anioNumero: 2026,
  anio,
  corte: "2026-12-15",
  emision: "2026-12-15",
  config,
  nombreColegio: "Escuela Nuevo Porvenir",
  cursoId: "c4",
  cursoNombre: "4° Básico",
  profesorJefe: "Docente",
  asignaturas: [
    ...asignaturas,
    { id: "lec", nombre: "Lectura", orden: 11 },
    { id: "tjec", nombre: "Taller jec", orden: 10 },
    { id: "tal", nombre: "Taller Folclore", orden: 14 },
  ],
  alumnos: [alumnos[0]],
  notasPorAlumno,
  asistenciaPorAlumno,
  diasCurso: dias10,
});
caso(
  "Exclusión en Actas Anuales: omite «Lectura», «Taller jec» y talleres del acta",
  actaSinBloques.asignaturas.map((a) => a.id).join(",") === asignaturas.map((a) => a.id).join(",") &&
    actaSinBloques.estudiantes[0].asignaturas.length === asignaturas.length,
  actaSinBloques.asignaturas.map((a) => a.nombre).join(", "),
);

console.log(`${pruebas - fallos}/${pruebas} comprobaciones correctas`);
console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
