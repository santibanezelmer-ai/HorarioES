// Documento PDF de «Informes de notas» (A4 vertical, una ficha por página), con la estructura de
// las planillas del establecimiento: encabezado con logo y datos oficiales, texto de reconocimiento,
// concentración de notas, asistencia, observaciones y firmas.
// Este mismo documento se usa para la vista previa, la descarga y la impresión.
// Se carga solo en el navegador y bajo demanda (import dinámico desde la pantalla).
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

// Documento oficial: sin cortar palabras con guion al final de línea («OFICIAL-MENTE»).
Font.registerHyphenationCallback((palabra) => [palabra]);
import { fechaCorta, type FichaInforme } from "@/lib/informes-fichas";
import { formatoNota, formatoPorcentaje } from "@/lib/informes-notas";

export interface LogoPdf {
  src: string; // data URL PNG
  ancho: number;
  alto: number;
}

const BORDE = "#4b4b4b";
const FONDO_CABECERA = "#e8e8e8";

const s = StyleSheet.create({
  pagina: {
    paddingTop: 36,
    paddingBottom: 34,
    paddingHorizontal: 42,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#111111",
  },
  encabezado: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  logoCaja: {
    width: 64,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  titulos: { flex: 1 },
  tituloDoc: { fontFamily: "Helvetica-Bold", fontSize: 13, letterSpacing: 0.4 },
  nombreColegio: { fontFamily: "Helvetica-Bold", fontSize: 10.5, marginTop: 3 },
  datos: { width: 170, borderWidth: 0.8, borderColor: BORDE },
  datoFila: { flexDirection: "row", borderBottomWidth: 0.8, borderColor: BORDE },
  datoFilaUltima: { flexDirection: "row" },
  datoEtiqueta: {
    width: 88,
    paddingVertical: 2.5,
    paddingHorizontal: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
    backgroundColor: FONDO_CABECERA,
    borderRightWidth: 0.8,
    borderColor: BORDE,
  },
  datoValor: { flex: 1, paddingVertical: 2.5, paddingHorizontal: 4, fontSize: 8 },
  texto: {
    borderWidth: 0.8,
    borderColor: BORDE,
    paddingVertical: 9,
    paddingHorizontal: 12,
    textAlign: "center",
    marginBottom: 12,
  },
  // En puntos: react-pdf duplica los valores sin unidad (1.25 → 22,5 pt con letra de 9 pt)
  textoParrafo: { lineHeight: "11.5pt" },
  textoNombre: { fontFamily: "Helvetica-Bold", fontSize: 12, marginVertical: 6 },
  tituloSeccion: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    textAlign: "center",
    paddingVertical: 4,
    backgroundColor: FONDO_CABECERA,
    borderWidth: 0.8,
    borderColor: BORDE,
    borderBottomWidth: 0,
  },
  tabla: { borderWidth: 0.8, borderColor: BORDE, borderBottomWidth: 0 },
  fila: { flexDirection: "row", borderBottomWidth: 0.8, borderColor: BORDE, minHeight: 18 },
  filaCabecera: { backgroundColor: FONDO_CABECERA },
  celdaAsig: {
    paddingVertical: 4,
    paddingHorizontal: 5,
    borderRightWidth: 0.8,
    borderColor: BORDE,
    justifyContent: "center",
  },
  celda: {
    borderRightWidth: 0.8,
    borderColor: BORDE,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
  },
  celdaUltima: { alignItems: "center", justifyContent: "center", paddingVertical: 4 },
  negrita: { fontFamily: "Helvetica-Bold" },
  cabeceraTexto: { fontFamily: "Helvetica-Bold", fontSize: 8, textAlign: "center" },
  asistencia: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  asistenciaEtiqueta: { fontFamily: "Helvetica-Bold", fontSize: 10.5 },
  asistenciaValor: { fontFamily: "Helvetica-Bold", fontSize: 12, marginLeft: 8 },
  asistenciaDetalle: { fontSize: 7.5, color: "#444444", marginTop: 2 },
  observaciones: { borderWidth: 0.8, borderColor: BORDE, height: 62, padding: 5, marginTop: 10 },
  firmas: { flexDirection: "row", justifyContent: "space-between", marginTop: 46 },
  firma: { width: "42%", alignItems: "center" },
  firmaNombre: { fontSize: 8.5, marginBottom: 3, minHeight: 11 },
  firmaLinea: { borderTopWidth: 0.8, borderColor: "#111111", width: "100%", paddingTop: 4 },
  firmaEtiqueta: { fontFamily: "Helvetica-Bold", fontSize: 8, textAlign: "center" },
  pie: {
    position: "absolute",
    bottom: 16,
    left: 42,
    right: 42,
    fontSize: 7,
    color: "#666666",
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

const ANCHO_ASIG = 160;

function TablaSemestral({ f }: { f: FichaInforme }) {
  const cols = f.notas.columnasNotas;
  const idx = Array.from({ length: cols }, (_, i) => i);
  return (
    <View wrap={false}>
      <Text style={s.tituloSeccion}>{f.titulo}</Text>
      <View style={s.tabla}>
        <View style={[s.fila, s.filaCabecera]}>
          <View style={[s.celdaAsig, { width: ANCHO_ASIG }]}>
            <Text style={s.cabeceraTexto}>ASIGNATURA</Text>
          </View>
          {idx.map((i) => (
            <View key={i} style={[s.celda, { flex: 1 }]}>
              <Text style={s.cabeceraTexto}>{`NOTA ${i + 1}`}</Text>
            </View>
          ))}
          <View style={[s.celdaUltima, { width: 62 }]}>
            <Text style={s.cabeceraTexto}>PROMEDIO</Text>
          </View>
        </View>
        {f.notas.filas.map((fila) => (
          <View key={fila.asignatura.id} style={s.fila}>
            <View style={[s.celdaAsig, { width: ANCHO_ASIG }]}>
              <Text>{fila.asignatura.nombre.toLocaleUpperCase("es-CL")}</Text>
            </View>
            {idx.map((i) => (
              <View key={i} style={[s.celda, { flex: 1 }]}>
                <Text>{fila.notas[i] !== undefined ? formatoNota(fila.notas[i]) : ""}</Text>
              </View>
            ))}
            <View style={[s.celdaUltima, { width: 62 }]}>
              <Text style={s.negrita}>{formatoNota(fila.promedio)}</Text>
            </View>
          </View>
        ))}
        <View style={s.fila}>
          <View style={[s.celdaAsig, { flex: 1, borderRightWidth: 0.8, alignItems: "flex-end" }]}>
            <Text style={s.negrita}>PROMEDIO GENERAL</Text>
          </View>
          <View style={[s.celdaUltima, { width: 62 }]}>
            <Text style={s.negrita}>{formatoNota(f.notas.promedioGeneral)}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

function TablaAnual({ f }: { f: FichaInforme }) {
  const col = (texto: string, ultima = false, bold = false) => (
    <View style={[ultima ? s.celdaUltima : s.celda, { flex: 1 }]}>
      <Text style={bold ? s.negrita : undefined}>{texto}</Text>
    </View>
  );
  return (
    <View wrap={false}>
      <Text style={s.tituloSeccion}>{f.titulo}</Text>
      <View style={s.tabla}>
        <View style={[s.fila, s.filaCabecera]}>
          <View style={[s.celdaAsig, { width: ANCHO_ASIG + 30 }]}>
            <Text style={s.cabeceraTexto}>ASIGNATURA</Text>
          </View>
          {["PRIMER SEMESTRE", "SEGUNDO SEMESTRE", "PROMEDIO ANUAL"].map((t, i) => (
            <View key={t} style={[i === 2 ? s.celdaUltima : s.celda, { flex: 1 }]}>
              <Text style={s.cabeceraTexto}>{t}</Text>
            </View>
          ))}
        </View>
        {f.notas.filas.map((fila) => (
          <View key={fila.asignatura.id} style={s.fila}>
            <View style={[s.celdaAsig, { width: ANCHO_ASIG + 30 }]}>
              <Text>{fila.asignatura.nombre.toLocaleUpperCase("es-CL")}</Text>
            </View>
            {col(formatoNota(fila.s1))}
            {col(formatoNota(fila.s2))}
            {col(formatoNota(fila.anual), true, true)}
          </View>
        ))}
        <View style={s.fila}>
          <View style={[s.celdaAsig, { width: ANCHO_ASIG + 30 }]}>
            <Text style={s.negrita}>PROMEDIO POR SEMESTRE</Text>
          </View>
          {col(formatoNota(f.notas.promedioSemestre1), false, true)}
          {col(formatoNota(f.notas.promedioSemestre2), false, true)}
          {col(formatoNota(f.notas.promedioSemestresAnual), true, true)}
        </View>
        <View style={s.fila}>
          {/* La etiqueta ocupa asignatura + dos semestres: el valor queda bajo «PROMEDIO ANUAL» */}
          <View style={{ width: ANCHO_ASIG + 30 }} />
          {/* Mismos bordes que las celdas de arriba (en blanco) para que las columnas coincidan */}
          <View style={[s.celda, { flex: 1, borderColor: "#ffffff" }]} />
          <View style={[s.celda, { flex: 1, alignItems: "flex-end" }]}>
            <Text style={[s.negrita, { marginRight: 6 }]}>PROMEDIO GENERAL</Text>
          </View>
          {col(formatoNota(f.notas.promedioGeneral), true, true)}
        </View>
      </View>
    </View>
  );
}

export function FichaPagina({ f, logo }: { f: FichaInforme; logo: LogoPdf | null }) {
  const proporcion = logo ? logo.ancho / logo.alto : 1;
  // El logo conserva sus proporciones dentro de la caja de 64×72 pt
  const logoTam =
    proporcion > 64 / 72
      ? { width: 64, height: 64 / proporcion }
      : { width: 72 * proporcion, height: 72 };
  const a = f.asistencia;
  return (
    <Page size="A4" orientation="portrait" style={s.pagina}>
      <View style={s.encabezado} wrap={false}>
        <View style={s.logoCaja}>{logo && <Image src={logo.src} style={logoTam} />}</View>
        <View style={s.titulos}>
          <Text style={s.tituloDoc}>CONCENTRACIÓN DE NOTAS</Text>
          <Text style={s.nombreColegio}>{f.encabezado.nombreOficial}</Text>
        </View>
        <View style={s.datos}>
          {[
            ["PROVINCIA", f.encabezado.provincia],
            ["COMUNA", f.encabezado.comuna],
            ["AÑO ESCOLAR", String(f.anio)],
            ["ROL BASE DATOS", f.encabezado.rbd],
          ].map(([k, v], i) => (
            <View key={k} style={i === 3 ? s.datoFilaUltima : s.datoFila}>
              <Text style={s.datoEtiqueta}>{k}</Text>
              <Text style={s.datoValor}>{v}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={s.texto} wrap={false}>
        <Text style={s.textoParrafo}>{f.textoOficial}</Text>
        <Text style={s.textoNombre}>{f.nombreEstudiante}</Text>
        <Text style={s.textoParrafo}>{f.textoNivel}</Text>
      </View>

      {f.periodo === "anual" ? <TablaAnual f={f} /> : <TablaSemestral f={f} />}

      <View wrap={false}>
        <View style={s.asistencia}>
          <Text style={s.asistenciaEtiqueta}>PORCENTAJE ASISTENCIA:</Text>
          <Text style={s.asistenciaValor}>{formatoPorcentaje(a.porcentaje)}</Text>
        </View>
        <Text style={s.asistenciaDetalle}>
          {`Calculado con los registros al ${fechaCorta(f.fechaCorte)}: ${a.asistencias} asistencia(s) en ${a.diasLectivos} día(s) lectivo(s).`}
        </Text>
        <View style={s.observaciones}>
          <Text style={s.negrita}>OBSERVACIONES:</Text>
        </View>
      </View>

      <View style={s.firmas} wrap={false}>
        <View style={s.firma}>
          <Text style={s.firmaNombre}>{f.profesorJefe ?? ""}</Text>
          <View style={s.firmaLinea}>
            <Text style={s.firmaEtiqueta}>NOMBRE, FIRMA PROFESOR JEFE</Text>
          </View>
        </View>
        <View style={s.firma}>
          <Text style={s.firmaNombre}> </Text>
          <View style={s.firmaLinea}>
            <Text style={s.firmaEtiqueta}>NOMBRE, FIRMA APODERADO</Text>
          </View>
        </View>
      </View>

      <View style={s.pie} fixed>
        <Text>{`Fecha de corte: ${fechaCorta(f.fechaCorte)}`}</Text>
        <Text>{`Emitido el ${fechaCorta(f.fechaEmision)}`}</Text>
      </View>
    </Page>
  );
}

export function DocumentoInformes({
  fichas,
  logo,
  titulo,
}: {
  fichas: readonly FichaInforme[];
  logo: LogoPdf | null;
  titulo: string;
}) {
  return (
    <Document title={titulo} author="HorarioES" language="es-CL">
      {fichas.map((f) => (
        <FichaPagina key={f.alumnoId} f={f} logo={logo} />
      ))}
    </Document>
  );
}
