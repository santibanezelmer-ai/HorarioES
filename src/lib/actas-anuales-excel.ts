// Exportación Excel (.xlsx) institucional para «Actas Anuales».
// Genera una hoja por curso (1° a 8° Básico) con identificación, nómina, calificaciones por
// asignatura, promedios S1/S2/Anual, asistencia, situación final, fila de promedios del curso,
// bloque de indicadores estadísticos y firmas; más una hoja «Resumen Cursos» al exportar varios.
import type * as XLSXType from "xlsx";
import type { ActaAnualCurso } from "@/lib/actas-anuales";
import { fechaCorta } from "@/lib/informes-fichas";
import { formatoPorcentaje, redondear1 } from "@/lib/informes-notas";

function numNota(v: number | null): number | "" {
  return v === null ? "" : redondear1(v);
}

function nombreHojaUnico(base: string, usados: Set<string>): string {
  const limpio = base.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Acta";
  let candidato = limpio;
  let k = 2;
  while (usados.has(candidato.toLowerCase())) {
    candidato = `${limpio.slice(0, 25)} ${k++}`;
  }
  usados.add(candidato.toLowerCase());
  return candidato;
}

/** Construye el libro Excel completo en memoria (puro y verificable en pruebas). */
export function construirWorkbookActas(
  XLSX: typeof XLSXType,
  actas: readonly ActaAnualCurso[],
): XLSXType.WorkBook {
  const wb = XLSX.utils.book_new();
  const usados = new Set<string>();

  if (actas.length > 1) {
    const filasResumen: Array<Array<string | number>> = [
      [`RESUMEN DE ACTAS ANUALES — AÑO ESCOLAR ${actas[0].anio}`],
      [
        `Establecimiento: ${actas[0].encabezado.nombreOficial}`,
        "",
        actas[0].encabezado.rbd ? `RBD: ${actas[0].encabezado.rbd}` : "",
        "",
        `Fecha de corte: ${fechaCorta(actas[0].fechaCorte)}`,
        "",
        `Emitido: ${fechaCorta(actas[0].fechaEmision)}`,
      ],
      [],
      [
        "Curso",
        "Docente responsable",
        "Estudiantes",
        "Evaluados",
        "Prom. S1",
        "Prom. S2",
        "Prom. Anual",
        "Mayor",
        "Menor",
        "Promovidos",
        "% Promov.",
        "Pend. revisión",
        "% Pend.",
        "Retirados",
        "Asist. Prom.",
      ],
      ...actas.map((a) => {
        const e = a.estadisticas;
        return [
          a.cursoNombre,
          a.profesorJefe ?? "Sin asignar",
          e.totalEstudiantes,
          e.evaluados,
          numNota(e.promedioS1Curso),
          numNota(e.promedioS2Curso),
          numNota(e.promedioGeneralCurso),
          numNota(e.mayorPromedio),
          numNota(e.menorPromedio),
          e.promovidos,
          e.promovidosPct !== null ? formatoPorcentaje(e.promovidosPct) : "—",
          e.pendientesRevision,
          e.pendientesRevisionPct !== null ? formatoPorcentaje(e.pendientesRevisionPct) : "—",
          e.retirados,
          formatoPorcentaje(e.asistenciaPromedioCurso),
        ];
      }),
    ];
    const wsRes = XLSX.utils.aoa_to_sheet(filasResumen);
    wsRes["!cols"] = [
      { wch: 16 },
      { wch: 26 },
      { wch: 12 },
      { wch: 11 },
      { wch: 10 },
      { wch: 10 },
      { wch: 12 },
      { wch: 9 },
      { wch: 9 },
      { wch: 12 },
      { wch: 11 },
      { wch: 14 },
      { wch: 10 },
      { wch: 10 },
      { wch: 12 },
    ];
    const nombreRes = nombreHojaUnico("Resumen Cursos", usados);
    XLSX.utils.book_append_sheet(wb, wsRes, nombreRes);
  }

  for (const acta of actas) {
    const est = acta.estadisticas;
    const asigHeaders = acta.asignaturas.map((a) =>
      a.nombre.toLocaleUpperCase("es-CL"),
    );

    const filas: Array<Array<string | number>> = [
      [`ACTA ANUAL DE CALIFICACIONES — AÑO ESCOLAR ${acta.anio}`],
      [
        `Establecimiento: ${acta.encabezado.nombreOficial}`,
        "",
        "",
        "",
        acta.encabezado.rbd ? `RBD: ${acta.encabezado.rbd}` : "",
        "",
        acta.encabezado.comuna ? `Comuna: ${acta.encabezado.comuna}` : "",
        "",
        acta.encabezado.provincia ? `Provincia: ${acta.encabezado.provincia}` : "",
      ],
      [
        `Curso: ${acta.cursoNombre}`,
        "",
        "",
        "",
        `Docente responsable: ${acta.profesorJefe ?? "Sin asignar"}`,
        "",
        "",
        `Corte: ${fechaCorta(acta.fechaCorte)}`,
        `Emitido: ${fechaCorta(acta.fechaEmision)}`,
      ],
      [],
      [
        "N°",
        "RUN",
        "Nombres",
        "Apellido Paterno",
        "Apellido Materno",
        ...asigHeaders,
        "Prom. S1",
        "Prom. S2",
        "Prom. Anual",
        "Asistencia %",
        "Situación Final",
        "Observación / Motivo de revisión",
      ],
    ];

    for (const al of acta.estudiantes) {
      filas.push([
        al.numeroLista ?? "",
        al.rut ?? "",
        al.nombres.toLocaleUpperCase("es-CL"),
        al.apellidoPaterno.toLocaleUpperCase("es-CL"),
        al.apellidoMaterno.toLocaleUpperCase("es-CL"),
        ...al.asignaturas.map((c) => (c.conceptual ? "" : numNota(c.anual))),
        numNota(al.promedioS1),
        numNota(al.promedioS2),
        numNota(al.promedioAnual),
        al.asistenciaCompleta && al.asistenciaPct !== null
          ? formatoPorcentaje(al.asistenciaPct)
          : "—",
        al.situacionFinal,
        al.motivoRevision ?? "",
      ]);
    }

    // Fila de promedios del curso
    filas.push([
      "",
      "",
      "PROMEDIO DEL CURSO",
      "",
      "",
      ...acta.asignaturas.map((a) => {
        const p = est.promediosPorAsignatura[a.id];
        return !p || p.conceptual ? "" : numNota(p.anual);
      }),
      numNota(est.promedioS1Curso),
      numNota(est.promedioS2Curso),
      numNota(est.promedioGeneralCurso),
      est.asistenciaPromedioCurso !== null ? formatoPorcentaje(est.asistenciaPromedioCurso) : "—",
      "",
      "",
    ]);

    filas.push([]);
    filas.push(["INDICADORES ESTADÍSTICOS DEL CURSO", "Valor", "Porcentaje / Detalle"]);
    filas.push(["Promedio general del curso", numNota(est.promedioGeneralCurso), ""]);
    filas.push([
      "Promedio Semestre 1 / Semestre 2",
      numNota(est.promedioS1Curso),
      est.promedioS2Curso !== null ? `S2: ${redondear1(est.promedioS2Curso).toFixed(1)}` : "S2: —",
    ]);
    filas.push(["Promedio más alto (Mayor)", numNota(est.mayorPromedio), ""]);
    filas.push(["Promedio más bajo (Menor)", numNota(est.menorPromedio), ""]);
    filas.push(["Total estudiantes", est.totalEstudiantes, `Evaluados: ${est.evaluados}`]);
    filas.push([
      "Promovidos (Decreto 67)",
      est.promovidos,
      est.promovidosPct !== null ? formatoPorcentaje(est.promovidosPct) : "—",
    ]);
    filas.push([
      "Pendientes de revisión (Art. 11 / incomp.)",
      est.pendientesRevision,
      est.pendientesRevisionPct !== null ? formatoPorcentaje(est.pendientesRevisionPct) : "—",
    ]);
    filas.push(["Retirados / Sin calificaciones", est.retirados, `Sin notas: ${est.sinNotas}`]);
    filas.push([
      "Asistencia promedio del curso",
      formatoPorcentaje(est.asistenciaPromedioCurso),
      `${est.conAsistenciaCompleta} con registro completo · ${est.conAsistenciaIncompleta} incompleto`,
    ]);
    filas.push([
      "Distribución por tramos",
      `6,0–7,0: ${est.tramos.destacado} | 5,0–5,9: ${est.tramos.bueno}`,
      `4,0–4,9: ${est.tramos.suficiente} | <4,0: ${est.tramos.insuficiente}`,
    ]);

    filas.push([]);
    filas.push([]);
    filas.push([
      "___________________________",
      "",
      "",
      "___________________________",
      "",
      "",
      "___________________________",
    ]);
    filas.push([
      acta.profesorJefe ? `Profesor(a) Jefe: ${acta.profesorJefe}` : "Profesor(a) Jefe",
      "",
      "",
      "Jefe(a) de UTP",
      "",
      "",
      "Director(a) del Establecimiento",
    ]);

    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws["!cols"] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 24 },
      { wch: 18 },
      { wch: 18 },
      ...acta.asignaturas.map(() => ({ wch: 11 })),
      { wch: 10 },
      { wch: 10 },
      { wch: 12 },
      { wch: 13 },
      { wch: 22 },
      { wch: 42 },
    ];
    const hoja = nombreHojaUnico(acta.cursoNombre, usados);
    XLSX.utils.book_append_sheet(wb, ws, hoja);
  }

  return wb;
}

/** Descarga el archivo .xlsx en el navegador cargando la librería xlsx bajo demanda. */
export async function exportarActasExcel(actas: readonly ActaAnualCurso[], nombreBase: string) {
  if (!actas.length) return;
  const XLSX = await import("xlsx");
  const wb = construirWorkbookActas(XLSX, actas);
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nombreBase}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
