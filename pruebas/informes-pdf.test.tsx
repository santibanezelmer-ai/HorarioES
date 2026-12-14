// Informes de notas: genera el PDF real (react-pdf) y comprueba páginas A4 y una ficha por
// estudiante. Usa datos sintéticos; con INFORMES_PLANILLAS usa las notas de las planillas del
// establecimiento (archivo local fuera del repositorio, contiene notas reales). Escribe el PDF en
// INFORMES_PDF_SALIDA (si se define) para revisarlo visualmente.
// Uso: node pruebas/construir-esm.mjs pruebas/informes-pdf.test.tsx
import { readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { DocumentoInformes, type LogoPdf } from "@/components/informes/FichaInformePdf";
import { construirFicha, type FichaInforme } from "@/lib/informes-fichas";
import type { AsignaturaInforme, NotaRegistrada, PeriodoInforme } from "@/lib/informes-notas";

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

const RUTA = process.env.INFORMES_PLANILLAS;
const sinteticos = {
  asignaturas: ["LENGUAJE", "MATEMÁTICAS", "CIENCIAS NATURALES", "HISTORIA", "INGLÉS"],
  casos: Array.from({ length: 16 }, (_, k) => ({
    alias: `Estudiante ${String(k + 1).padStart(2, "0")}`,
    anual: {
      s1: [5.5, 6.0, k % 3 ? 4.5 : null, 6.2, 5.8],
      notas_s2: [[6.0, 5.5, 7.0], [4.0 + (k % 3)], [], [6.5, 6.0], [5.0, 5.5, 6.0, 7.0]],
    },
  })),
};
const fx = (RUTA ? JSON.parse(readFileSync(RUTA, "utf8")) : sinteticos) as {
  asignaturas: string[];
  casos: Array<{ alias: string; anual: { s1: (number | null)[]; notas_s2: number[][] } }>;
};
const asignaturas: AsignaturaInforme[] = [
  ...fx.asignaturas.map((nombre, i) => ({ id: `a${i}`, nombre, orden: i })),
  { id: "ori", nombre: "Orientación", orden: 99 },
];
const anio = {
  s1: { nombre: "Primer semestre", inicio: "2026-03-02", fin: "2026-07-10" },
  s2: { nombre: "Segundo semestre", inicio: "2026-07-27", fin: "2026-12-18" },
};
const config = {
  nombre_oficial: "Escuela de prueba",
  provincia: "Provincia",
  comuna: "Comuna",
  rbd: "00000-0",
  decreto: "N° 0000 DE 1900",
};
// Asistencia sintética del curso: días hábiles de marzo a diciembre (hasta el corte)
const dias: string[] = [];
for (
  let d = new Date("2026-03-02T12:00:00Z");
  d <= new Date("2026-12-09T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1)
) {
  const iso = d.toISOString().slice(0, 10);
  const dow = d.getUTCDay();
  if (dow !== 0 && dow !== 6 && !(iso > "2026-07-10" && iso < "2026-07-27")) dias.push(iso);
}

function fichas(periodo: PeriodoInforme): FichaInforme[] {
  return fx.casos.map((c, k) => {
    const notas: NotaRegistrada[] = [
      ...c.anual.s1.flatMap((v, i) =>
        v === null
          ? []
          : [{ asignatura_id: `a${i}`, nota: v, ponderacion: 1, fecha: "2026-05-04" }],
      ),
      ...c.anual.notas_s2.flatMap((l, i) =>
        l.map((nota, j) => ({
          asignatura_id: `a${i}`,
          nota,
          ponderacion: 1,
          fecha: `2026-09-${String(1 + j).padStart(2, "0")}`,
        })),
      ),
    ];
    const id = `al${k}`;
    const asistencia = dias
      .filter((_, i) => (i + k) % (k + 5) !== 0) // cada estudiante con distinta cantidad de faltas
      .map((fecha, i) => ({ alumno_id: id, fecha, estado: i % 9 === 0 ? "atrasado" : "presente" }));
    return construirFicha({
      periodo,
      anioNumero: 2026,
      anio,
      corte: "2026-12-09",
      emision: "2026-12-09",
      config,
      nombreColegio: "Escuela",
      cursoNombre: "4° Básico",
      profesorJefe: "Profesor Jefe de Prueba",
      asignaturas,
      alumno: {
        id,
        nombres: c.alias,
        apellidos: "Apellido Prueba",
        fecha_ingreso: null,
        retirado_en: null,
      },
      notas,
      asistencia,
      diasCurso: new Set(dias),
    });
  });
}

// Logo de prueba (en la app se usa el logo_url del colegio)
const logoRuta = process.env.INFORMES_LOGO_PRUEBA;
const logo: LogoPdf | null = logoRuta
  ? {
      src: `data:image/png;base64,${readFileSync(logoRuta).toString("base64")}`,
      ancho: 1524,
      alto: 1754,
    }
  : null;

for (const periodo of ["s2", "anual", "s1"] as PeriodoInforme[]) {
  const lista = fichas(periodo);
  const buf = await renderToBuffer(
    createElement(DocumentoInformes, {
      fichas: lista,
      logo,
      titulo: `Informes ${periodo}`,
    }) as never,
  );
  const texto = buf.toString("latin1");
  const paginas = (texto.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const a4 = /\/MediaBox\s*\[\s*0\s+0\s+595\.2?8?\d*\s+841\.8?9?\d*\s*\]/.test(texto);
  caso(
    `${periodo}: un PDF con una página A4 por estudiante`,
    paginas === fx.casos.length && a4,
    `${paginas} páginas`,
  );
  const salida = process.env.INFORMES_PDF_SALIDA;
  if (salida) writeFileSync(salida.replace("{p}", periodo), buf);
}

// Integración: cierre administrativo 15-12-2026 emitido el 14-12-2026 con notas S2 en misma fecha
const anioCierre = {
  s1: { nombre: "Semestre 1", inicio: "2026-03-01", fin: "2026-07-15" },
  s2: { nombre: "Semestre 2", inicio: "2026-08-01", fin: "2026-12-15" },
};
const notasCierreDesordenadas: NotaRegistrada[] = [
  { asignatura_id: "a0", nota: 6.2, ponderacion: 1, fecha: "2026-07-15", descripcion: "Nota 1 · 1er semestre", created_at: "2026-12-09T19:47:09Z" },
  { asignatura_id: "a0", nota: 5.7, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 3 · 2º semestre", created_at: "2026-12-09T19:47:09Z" },
  { asignatura_id: "a0", nota: 7.0, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 1 · 2º semestre", created_at: "2026-12-09T19:47:09Z" },
  { asignatura_id: "a0", nota: 6.5, ponderacion: 1, fecha: "2026-12-15", descripcion: "Nota 2 · 2º semestre", created_at: "2026-12-09T19:47:09Z" },
];
const fichaS2Cierre = construirFicha({
  periodo: "s2",
  anioNumero: 2026,
  anio: anioCierre,
  corte: "2026-12-15",
  emision: "2026-12-14",
  config,
  nombreColegio: "Escuela",
  cursoNombre: "4° Básico",
  profesorJefe: "Profesor Jefe de Prueba",
  asignaturas,
  alumno: { id: "cierre-s2", nombres: "Estudiante", apellidos: "Cierre", fecha_ingreso: null, retirado_en: null },
  notas: notasCierreDesordenadas,
  asistencia: [],
  diasCurso: new Set(),
});
const fichaAnualCierre = construirFicha({
  periodo: "anual",
  anioNumero: 2026,
  anio: anioCierre,
  corte: "2026-12-15",
  emision: "2026-12-14",
  config,
  nombreColegio: "Escuela",
  cursoNombre: "4° Básico",
  profesorJefe: "Profesor Jefe de Prueba",
  asignaturas,
  alumno: { id: "cierre-anual", nombres: "Estudiante", apellidos: "Cierre", fecha_ingreso: null, retirado_en: null },
  notas: notasCierreDesordenadas,
  asistencia: [],
  diasCurso: new Set(),
});
const bufCierre = await renderToBuffer(
  createElement(DocumentoInformes, {
    fichas: [fichaS2Cierre, fichaAnualCierre],
    logo,
    titulo: "Informes cierre 2026-12-15",
  }) as never,
);
const paginasCierre = (bufCierre.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
caso(
  "Cierre 15-12-2026 (S2 y anual): incluye notas S2 en orden Nota 1..3 y genera PDF válido",
  JSON.stringify(fichaS2Cierre.notas.filas[0].notas) === JSON.stringify([7.0, 6.5, 5.7]) &&
    fichaAnualCierre.notas.filas[0].s1 === 6.2 &&
    fichaAnualCierre.notas.filas[0].s2 !== null &&
    paginasCierre === 2,
  `notas=${JSON.stringify(fichaS2Cierre.notas.filas[0].notas)}, paginas=${paginasCierre}`,
);

console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
