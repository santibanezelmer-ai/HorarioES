// Documento PDF institucional de «Actas Anuales» (A4 horizontal, uno o varios cursos de 1° a 8°
// Básico). Reutiliza el mismo documento para vista previa, descarga e impresión.
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { etiquetaCortaAsignatura, type ActaAnualCurso, type SituacionFinal } from "@/lib/actas-anuales";
import type { LogoPdf } from "@/components/informes/FichaInformePdf";
import { fechaCorta } from "@/lib/informes-fichas";
import { formatoNota, formatoPorcentaje, redondear1 } from "@/lib/informes-notas";

Font.registerHyphenationCallback((palabra) => [palabra]);

const AZUL = "#1e3a5f";
const AZUL_SUAVE = "#eef3f9";
const BORDE = "#94a3b8";
const BORDE_CLARO = "#cbd5e1";
const FILA_PAR = "#f8fafc";
const TEXTO = "#0f172a";
const TEXTO_SUAVE = "#475569";

const s = StyleSheet.create({
  pagina: {
    paddingTop: 22,
    paddingBottom: 28,
    paddingHorizontal: 24,
    fontFamily: "Helvetica",
    fontSize: 7.5,
    color: TEXTO,
  },
  cabecera: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1.5,
    borderBottomColor: AZUL,
    paddingBottom: 8,
    marginBottom: 8,
  },
  logoCaja: {
    width: 44,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  titulos: { flex: 1 },
  tituloDoc: {
    fontFamily: "Helvetica-Bold",
    fontSize: 12,
    color: AZUL,
    letterSpacing: 0.4,
  },
  nombreColegio: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9.5,
    marginTop: 2,
    color: TEXTO,
  },
  subtituloDoc: {
    fontSize: 7.5,
    color: TEXTO_SUAVE,
    marginTop: 2,
  },
  metaCaja: {
    width: 245,
    borderWidth: 0.7,
    borderColor: BORDE,
    borderRadius: 2,
  },
  metaFila: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: BORDE_CLARO,
  },
  metaFilaUltima: { flexDirection: "row" },
  metaLabel: {
    width: 78,
    paddingVertical: 2,
    paddingHorizontal: 4,
    backgroundColor: AZUL_SUAVE,
    fontFamily: "Helvetica-Bold",
    fontSize: 6.5,
    color: AZUL,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
  },
  metaValor: {
    flex: 1,
    paddingVertical: 2,
    paddingHorizontal: 4,
    fontSize: 7,
  },
  tabla: {
    borderWidth: 0.7,
    borderColor: BORDE,
    borderBottomWidth: 0,
  },
  filaHeader: {
    flexDirection: "row",
    backgroundColor: AZUL,
    color: "#ffffff",
    minHeight: 20,
    alignItems: "stretch",
  },
  fila: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: BORDE_CLARO,
    minHeight: 14,
    alignItems: "stretch",
  },
  filaPar: { backgroundColor: FILA_PAR },
  filaResumen: {
    flexDirection: "row",
    backgroundColor: AZUL_SUAVE,
    borderTopWidth: 0.9,
    borderTopColor: AZUL,
    borderBottomWidth: 0.7,
    borderBottomColor: BORDE,
    minHeight: 16,
    alignItems: "stretch",
  },
  celdaNum: {
    width: 20,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  celdaNombre: {
    width: 146,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  celdaAsig: {
    flex: 1,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
    paddingHorizontal: 1,
  },
  celdaProm: {
    width: 30,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  celdaAsist: {
    width: 32,
    borderRightWidth: 0.5,
    borderRightColor: BORDE_CLARO,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  celdaSit: {
    width: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  thText: {
    fontFamily: "Helvetica-Bold",
    fontSize: 6.2,
    textAlign: "center",
    color: "#ffffff",
  },
  thLeft: {
    fontFamily: "Helvetica-Bold",
    fontSize: 6.5,
    color: "#ffffff",
  },
  tdText: { fontSize: 6.8 },
  tdBold: { fontFamily: "Helvetica-Bold", fontSize: 6.8 },
  tdRojo: { fontSize: 6.8, color: "#b91c1c", fontFamily: "Helvetica-Bold" },
  tdVerde: { fontSize: 6.5, color: "#15803d", fontFamily: "Helvetica-Bold" },
  tdAmbar: { fontSize: 6.5, color: "#b45309", fontFamily: "Helvetica-Bold" },
  tdMuted: { fontSize: 6.5, color: TEXTO_SUAVE },
  panelStats: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  cardStat: {
    flex: 1,
    borderWidth: 0.6,
    borderColor: BORDE_CLARO,
    borderRadius: 2,
    padding: 6,
    backgroundColor: "#ffffff",
  },
  cardTitulo: {
    fontFamily: "Helvetica-Bold",
    fontSize: 7,
    color: AZUL,
    marginBottom: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: BORDE_CLARO,
    paddingBottom: 2,
  },
  statLinea: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 2,
    fontSize: 6.8,
  },
  notaPie: {
    marginTop: 4,
    fontSize: 6.2,
    color: TEXTO_SUAVE,
  },
  firmas: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 24,
    marginTop: 22,
  },
  firma: { flex: 1, alignItems: "center" },
  firmaNombre: { fontSize: 7, minHeight: 10, marginBottom: 2, color: TEXTO },
  firmaLinea: {
    borderTopWidth: 0.7,
    borderTopColor: TEXTO,
    width: "100%",
    paddingTop: 3,
  },
  firmaEtiqueta: {
    fontFamily: "Helvetica-Bold",
    fontSize: 6.8,
    textAlign: "center",
    color: AZUL,
  },
  pie: {
    position: "absolute",
    bottom: 12,
    left: 24,
    right: 24,
    fontSize: 6.5,
    color: TEXTO_SUAVE,
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

function estiloSituacion(sit: SituacionFinal) {
  if (sit === "Promovido") return s.tdVerde;
  if (sit === "Pendiente de revisión") return s.tdAmbar;
  return s.tdMuted;
}

function textoSituacionPdf(sit: SituacionFinal): string {
  return sit === "Pendiente de revisión" ? "Pend. revisión" : sit;
}

function estiloNota(valor: number | null, bold = false) {
  if (valor === null) return s.tdMuted;
  if (redondear1(valor) < 4.0) return s.tdRojo;
  return bold ? s.tdBold : s.tdText;
}

function ActaCursoPagina({ acta, logo }: { acta: ActaAnualCurso; logo: LogoPdf | null }) {
  const est = acta.estadisticas;
  const proporcion = logo ? logo.ancho / logo.alto : 1;
  const logoTam =
    proporcion > 44 / 48
      ? { width: 44, height: 44 / proporcion }
      : { width: 48 * proporcion, height: 48 };
  const ubicacion = [acta.encabezado.comuna, acta.encabezado.provincia].filter(Boolean).join(" · ");

  return (
    <Page size="A4" orientation="landscape" style={s.pagina}>
      {/* Encabezado institucional */}
      <View style={s.cabecera} fixed>
        {logo && (
          <View style={s.logoCaja}>
            <Image src={logo.src} style={logoTam} />
          </View>
        )}
        <View style={s.titulos}>
          <Text style={s.tituloDoc}>{`ACTA ANUAL DE CALIFICACIONES — ${acta.anio}`}</Text>
          <Text style={s.nombreColegio}>{acta.encabezado.nombreOficial}</Text>
          <Text style={s.subtituloDoc}>
            {[
              acta.nivelOficial,
              acta.encabezado.decreto ? `DECRETO ${acta.encabezado.decreto}` : "",
              ubicacion,
            ]
              .filter(Boolean)
              .join("  ·  ")}
          </Text>
        </View>
        <View style={s.metaCaja}>
          {[
            ["CURSO", acta.cursoNombre],
            ["PROFESOR JEFE", acta.profesorJefe ?? "Sin asignar"],
            ["AÑO / RBD", `${acta.anio}${acta.encabezado.rbd ? `  ·  RBD ${acta.encabezado.rbd}` : ""}`],
            ["CORTE / EMISIÓN", `${fechaCorta(acta.fechaCorte)}  ·  ${fechaCorta(acta.fechaEmision)}`],
          ].map(([label, val], idx) => (
            <View key={label} style={idx === 3 ? s.metaFilaUltima : s.metaFila}>
              <Text style={s.metaLabel}>{label}</Text>
              <Text style={s.metaValor}>{val}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Tabla principal de estudiantes y calificaciones */}
      <View style={s.tabla}>
        <View style={s.filaHeader} fixed>
          <View style={s.celdaNum}>
            <Text style={s.thText}>N°</Text>
          </View>
          <View style={s.celdaNombre}>
            <Text style={s.thLeft}>ESTUDIANTE</Text>
          </View>
          {acta.asignaturas.map((a) => (
            <View key={a.id} style={s.celdaAsig}>
              <Text style={s.thText}>{etiquetaCortaAsignatura(a.nombre)}</Text>
            </View>
          ))}
          <View style={s.celdaProm}>
            <Text style={s.thText}>S1</Text>
          </View>
          <View style={s.celdaProm}>
            <Text style={s.thText}>S2</Text>
          </View>
          <View style={s.celdaProm}>
            <Text style={s.thText}>ANUAL</Text>
          </View>
          <View style={s.celdaAsist}>
            <Text style={s.thText}>ASIST.</Text>
          </View>
          <View style={s.celdaSit}>
            <Text style={s.thText}>SITUACIÓN</Text>
          </View>
        </View>

        {acta.estudiantes.map((al, idx) => (
          <View
            key={al.alumnoId}
            style={idx % 2 === 1 ? [s.fila, s.filaPar] : s.fila}
            wrap={false}
          >
            <View style={s.celdaNum}>
              <Text style={s.tdMuted}>{al.numeroLista ?? idx + 1}</Text>
            </View>
            <View style={s.celdaNombre}>
              <Text style={s.tdText}>{al.nombreCompleto.toLocaleUpperCase("es-CL")}</Text>
            </View>
            {al.asignaturas.map((c) => (
              <View key={c.asignaturaId} style={s.celdaAsig}>
                <Text style={c.conceptual ? s.tdMuted : estiloNota(c.anual)}>
                  {c.conceptual ? "—" : formatoNota(c.anual)}
                </Text>
              </View>
            ))}
            <View style={s.celdaProm}>
              <Text style={estiloNota(al.promedioS1)}>{formatoNota(al.promedioS1)}</Text>
            </View>
            <View style={s.celdaProm}>
              <Text style={estiloNota(al.promedioS2)}>{formatoNota(al.promedioS2)}</Text>
            </View>
            <View style={s.celdaProm}>
              <Text style={estiloNota(al.promedioAnual, true)}>{formatoNota(al.promedioAnual)}</Text>
            </View>
            <View style={s.celdaAsist}>
              <Text style={al.asistenciaCompleta ? s.tdText : s.tdMuted}>
                {al.asistenciaCompleta ? formatoPorcentaje(al.asistenciaPct) : "—"}
              </Text>
            </View>
            <View style={s.celdaSit}>
              <Text style={estiloSituacion(al.situacionFinal)}>
                {textoSituacionPdf(al.situacionFinal)}
              </Text>
            </View>
          </View>
        ))}

        {/* Fila de promedios del curso */}
        <View style={s.filaResumen} wrap={false}>
          <View style={s.celdaNum}>
            <Text style={s.tdBold}> </Text>
          </View>
          <View style={s.celdaNombre}>
            <Text style={s.tdBold}>PROMEDIO GENERAL DEL CURSO</Text>
          </View>
          {acta.asignaturas.map((a) => {
            const p = est.promediosPorAsignatura[a.id];
            return (
              <View key={a.id} style={s.celdaAsig}>
                <Text style={p?.conceptual ? s.tdMuted : estiloNota(p?.anual ?? null, true)}>
                  {p?.conceptual ? "—" : formatoNota(p?.anual ?? null)}
                </Text>
              </View>
            );
          })}
          <View style={s.celdaProm}>
            <Text style={s.tdBold}>{formatoNota(est.promedioS1Curso)}</Text>
          </View>
          <View style={s.celdaProm}>
            <Text style={s.tdBold}>{formatoNota(est.promedioS2Curso)}</Text>
          </View>
          <View style={s.celdaProm}>
            <Text style={s.tdBold}>{formatoNota(est.promedioGeneralCurso)}</Text>
          </View>
          <View style={s.celdaAsist}>
            <Text style={s.tdBold}>{formatoPorcentaje(est.asistenciaPromedioCurso)}</Text>
          </View>
          <View style={s.celdaSit}>
            <Text style={s.tdBold}>{`${est.evaluados}/${est.totalEstudiantes}`}</Text>
          </View>
        </View>
      </View>

      {/* Indicadores estadísticos + firmas (juntos para no partirse entre páginas) */}
      <View wrap={false}>
        <View style={s.panelStats}>
          <View style={s.cardStat}>
            <Text style={s.cardTitulo}>RENDIMIENTO DEL CURSO</Text>
            <View style={s.statLinea}>
              <Text>Promedio anual del curso</Text>
              <Text style={s.tdBold}>{formatoNota(est.promedioGeneralCurso) || "—"}</Text>
            </View>
            <View style={s.statLinea}>
              <Text>Promedio Semestre 1 / Semestre 2</Text>
              <Text style={s.tdBold}>
                {`${formatoNota(est.promedioS1Curso) || "—"}  /  ${formatoNota(est.promedioS2Curso) || "—"}`}
              </Text>
            </View>
            <View style={s.statLinea}>
              <Text>Promedio más alto / más bajo</Text>
              <Text style={s.tdBold}>
                {`${formatoNota(est.mayorPromedio) || "—"}  /  ${formatoNota(est.menorPromedio) || "—"}`}
              </Text>
            </View>
            <View style={s.statLinea}>
              <Text>{`Asistencia prom. (${est.conAsistenciaCompleta} con reg. completo)`}</Text>
              <Text style={s.tdBold}>{formatoPorcentaje(est.asistenciaPromedioCurso)}</Text>
            </View>
          </View>

          <View style={s.cardStat}>
            <Text style={s.cardTitulo}>SITUACIÓN FINAL (DECRETO 67)</Text>
            <View style={s.statLinea}>
              <Text>Estudiantes en nómina / Evaluados</Text>
              <Text style={s.tdBold}>{`${est.totalEstudiantes}  /  ${est.evaluados}`}</Text>
            </View>
            <View style={s.statLinea}>
              <Text>Promovidos</Text>
              <Text style={s.tdVerde}>
                {`${est.promovidos} (${formatoPorcentaje(est.promovidosPct)})`}
              </Text>
            </View>
            <View style={s.statLinea}>
              <Text>Pendientes de revisión (Art. 11 / incomp.)</Text>
              <Text style={s.tdAmbar}>
                {`${est.pendientesRevision} (${formatoPorcentaje(est.pendientesRevisionPct)})`}
              </Text>
            </View>
            <View style={s.statLinea}>
              <Text>Retirados / Sin calificaciones</Text>
              <Text style={s.tdBold}>{`${est.retirados}  /  ${est.sinNotas}`}</Text>
            </View>
          </View>

          <View style={s.cardStat}>
            <Text style={s.cardTitulo}>DISTRIBUCIÓN POR TRAMOS</Text>
            <View style={s.statLinea}>
              <Text>Destacado (6,0 – 7,0)</Text>
              <Text style={s.tdBold}>{String(est.tramos.destacado)}</Text>
            </View>
            <View style={s.statLinea}>
              <Text>Bueno (5,0 – 5,9)</Text>
              <Text style={s.tdBold}>{String(est.tramos.bueno)}</Text>
            </View>
            <View style={s.statLinea}>
              <Text>Suficiente (4,0 – 4,9)</Text>
              <Text style={s.tdBold}>{String(est.tramos.suficiente)}</Text>
            </View>
            <View style={s.statLinea}>
              <Text>Insuficiente (&lt; 4,0)</Text>
              <Text style={est.tramos.insuficiente > 0 ? s.tdRojo : s.tdBold}>
                {String(est.tramos.insuficiente)}
              </Text>
            </View>
          </View>
        </View>

        <Text style={s.notaPie}>
          Nota: Conforme al Decreto 67 (Art. 10 y 11), ningún estudiante se clasifica
          automáticamente como reprobado: los casos que requieren análisis de antecedentes o tienen
          información incompleta quedan como «Pend. revisión». La asistencia considera días lectivos
          efectivamente matriculados; si el registro es incompleto aparece «—». Las asignaturas
          conceptuales no se promedian numéricamente.
        </Text>

        {/* Espacios de firmas */}
        <View style={s.firmas}>
          <View style={s.firma}>
            <Text style={s.firmaNombre}>{acta.profesorJefe ?? " "}</Text>
            <View style={s.firmaLinea}>
              <Text style={s.firmaEtiqueta}>PROFESOR(A) JEFE</Text>
            </View>
          </View>
          <View style={s.firma}>
            <Text style={s.firmaNombre}> </Text>
            <View style={s.firmaLinea}>
              <Text style={s.firmaEtiqueta}>JEFE(A) DE UTP</Text>
            </View>
          </View>
          <View style={s.firma}>
            <Text style={s.firmaNombre}> </Text>
            <View style={s.firmaLinea}>
              <Text style={s.firmaEtiqueta}>DIRECTOR(A) DEL ESTABLECIMIENTO</Text>
            </View>
          </View>
        </View>
      </View>

      <View style={s.pie} fixed>
        <Text>{`${acta.encabezado.nombreOficial} · ${acta.cursoNombre} · Año ${acta.anio}`}</Text>
        <Text
          render={({ pageNumber, totalPages }) =>
            `Corte ${fechaCorta(acta.fechaCorte)} · Emitido ${fechaCorta(acta.fechaEmision)} · Página ${pageNumber} de ${totalPages}`
          }
        />
      </View>
    </Page>
  );
}

export function DocumentoActasAnuales({
  actas,
  logo,
  titulo,
}: {
  actas: readonly ActaAnualCurso[];
  logo: LogoPdf | null;
  titulo: string;
}) {
  return (
    <Document title={titulo} author="HorarioES" language="es-CL">
      {actas.map((acta) => (
        <ActaCursoPagina key={acta.cursoId} acta={acta} logo={logo} />
      ))}
    </Document>
  );
}
