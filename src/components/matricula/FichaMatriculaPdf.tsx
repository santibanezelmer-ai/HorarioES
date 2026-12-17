// Documento PDF de la ficha de matrícula, dibujado sobre la planilla del establecimiento
// (Cuarto.xlsx, «FICHA MATRICULA ADMISIÓN»): mismas columnas, filas, bordes, rellenos verdes,
// rótulos, listas, casillas y siete bloques. La geometría viene de
// src/lib/matricula-plantilla-ficha.ts (planilla + seis filas de autorizados + recuadro de firma).
//
// Impresión como la planilla: hoja Carta vertical, márgenes 0,25" laterales y 0,75" arriba/abajo,
// centrada y ajustada al ancho (83 %). La planilla ocupa dos hojas; el corte se hace antes de
// «PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE» (fila 61) para que ninguna sección quede
// partida entre páginas. El mismo documento sirve para la vista previa, la descarga y la impresión:
// el logo del colegio y el recuadro de firma son parte del PDF, así salen iguales en ambos casos.
import { Document, Font, Image, Line, Page, Polyline, Rect, Svg, Text, View } from "@react-pdf/renderer";
import type { LogoPdf } from "@/components/informes/FichaInformePdf";
import type { FichaMatriculaModelo } from "@/lib/matricula-ficha";
import {
  ANCHOS_HELVETICA,
  CELDAS_CASILLAS_FICHA as CELDAS_CASILLAS,
  CELDAS_DATOS,
  CELDAS_ENCABEZADO,
  COLUMNAS_PT,
  ESTILO_ENCABEZADO,
  FILAS_PT,
  LINEAS_H,
  LINEAS_V,
  LOGO,
  PAGINA,
  PRIMERA_FILA_PAGINA_2,
  RECUADRO_FIRMA,
  RELLENOS,
  ROTULOS,
  type CeldaDato,
  type Rango,
} from "@/lib/matricula-plantilla-ficha";

/**
 * Paleta institucional del sitio web HorarioES (sincronizada con src/styles.css):
 * azul petróleo (--primary), petróleo suave (--primary-soft), azul marino (--navy / --foreground),
 * grafito (--muted-foreground) y blanco (--primary-foreground).
 */
const PALETA_SITIO = {
  primary: "#0F4C5C",
  primarySoft: "#E0F2F1",
  primaryForeground: "#FFFFFF",
  navy: "#0F172A",
  border: "#334155",
  muted: "#64748B",
} as const;

/** Filas con barra de sección (fondo azul petróleo y rótulo blanco). */
const FILAS_SECCION = new Set(
  RELLENOS.filter(([f1, , , , color]) => color === "verde" && f1 >= 7).map(([f1]) => f1),
);

Font.registerHyphenationCallback((palabra) => [palabra]);

/** Escala de impresión de la planilla (ajuste al ancho de la hoja Carta, en % entero como Excel). */
const ANCHO_TOTAL = COLUMNAS_PT.reduce((a, b) => a + b, 0);
export const ESCALA = Math.floor(((PAGINA.ancho - 2 * PAGINA.margenX) / ANCHO_TOTAL) * 100) / 100;
/** Filas de cada página (1 a 60 y 61 hasta el recuadro de firma). */
export const PAGINAS_FILAS: readonly [number, number][] = [
  [1, PRIMERA_FILA_PAGINA_2 - 1],
  [PRIMERA_FILA_PAGINA_2, FILAS_PT.length],
];
/** Marca de las fichas que aún no son matrículas oficializadas (la pone matricula-ficha.ts). */
export const MARCA_NO_OFICIAL = "FICHA NO OFICIALIZADA";
export const FORMATO_FICHA = { size: "LETTER" as const, orientation: "portrait" as const };

const X0 = (PAGINA.ancho - ANCHO_TOTAL * ESCALA) / 2;
const Y0 = PAGINA.margenY;
const GROSOR = 0.75 * ESCALA; // línea fina de Excel (1 px)
const RELLENO_TEXTO = 2.25 * ESCALA; // margen interno de celda (3 px)

const colX: number[] = [0];
COLUMNAS_PT.forEach((w) => colX.push(colX[colX.length - 1] + w));
const filaY: number[] = [0];
FILAS_PT.forEach((h) => filaY.push(filaY[filaY.length - 1] + h));

/** Caja en puntos de página de un rango [fila1, col1, fila2, col2] dentro de una página. */
function caja(r: Rango, desde: number) {
  const [f1, c1, f2, c2] = r;
  return {
    left: X0 + colX[c1 - 1] * ESCALA,
    top: Y0 + (filaY[f1 - 1] - filaY[desde - 1]) * ESCALA,
    width: (colX[c2] - colX[c1 - 1]) * ESCALA,
    height: (filaY[f2] - filaY[f1 - 1]) * ESCALA,
  };
}

const enPagina = (fila: number, [d, h]: readonly [number, number]) => fila >= d && fila <= h;

/** Ancho de un texto en Helvetica (las letras con tilde miden lo mismo que sin ella). */
export function anchoTexto(t: string, tamano: number, negrita: boolean): number {
  const tabla = negrita ? ANCHOS_HELVETICA["Helvetica-Bold"] : ANCHOS_HELVETICA.Helvetica;
  let total = 0;
  for (const ch of t.normalize("NFD").replace(/[̀-ͯ]/g, "")) {
    const i = ch.charCodeAt(0) - 32;
    total += i >= 0 && i < tabla.length ? tabla[i] : ch === "¿" ? 611 : ch === "°" ? 400 : 556;
  }
  return (total / 1000) * tamano;
}

/** Tamaño de letra para que el texto quepa en una línea (no se corta como en la pantalla de Excel). */
function tamanoQueCabe(t: string, tamano: number, negrita: boolean, ancho: number): number {
  const disponible = ancho - 2 * RELLENO_TEXTO;
  const w = anchoTexto(t, tamano, negrita);
  return w <= disponible ? tamano : Math.max(tamano * 0.5, (tamano * disponible) / w);
}

interface EstiloCelda {
  b?: boolean;
  s?: number;
  col?: string | null;
  h?: string;
  v?: string;
  w?: boolean;
}

/**
 * En la planilla, la fecha de nacimiento (G11) y el año de ingreso (C35) son valores numéricos y
 * Excel los alinea a la derecha (alineación «general»); el resto de los datos son texto.
 */
const ALINEADAS_DERECHA: Partial<Record<CeldaDato, true>> = { G11: true, C35: true };
/** Celdas cuyo texto desborda hacia las celdas vacías de la derecha, como en Excel. */
const DESBORDE_DATOS: Partial<Record<CeldaDato, Rango>> = { D33: [33, 4, 33, 9] };

function TextoCelda({
  r,
  texto,
  desde,
  estilo,
  anchoExtra,
}: {
  r: Rango;
  texto: string;
  desde: number;
  estilo: EstiloCelda;
  /** Rango más ancho donde puede desbordar (como Excel cuando las celdas vecinas están vacías). */
  anchoExtra?: Rango;
}) {
  if (!texto) return null;
  const k = caja(anchoExtra ?? r, desde);
  const alto = caja(r, desde);
  const negrita = !!estilo.b;
  const base = (estilo.s ?? 10) * ESCALA;
  const tam = estilo.w ? base : tamanoQueCabe(texto, base, negrita, k.width);
  const h = estilo.h === "center" || estilo.h === "centerContinuous" ? "center" : estilo.h === "right" ? "right" : "left";
  const v = estilo.v === "center" ? "center" : estilo.v === "top" ? "flex-start" : "flex-end";
  // Excel deja que una línea desborde verticalmente una fila baja (p. ej. barras de 12 pt);
  // react-pdf en cambio omite el texto que no cabe, así que se agranda la caja hacia el lado libre.
  const necesario = estilo.w ? 0 : tam * 1.3 + 2 * ESCALA;
  const extra = Math.max(0, necesario - alto.height);
  const top = v === "flex-end" ? alto.top - extra : v === "center" ? alto.top - extra / 2 : alto.top;
  return (
    <View
      style={{
        position: "absolute",
        left: k.left,
        top,
        width: k.width,
        height: alto.height + extra,
        paddingHorizontal: RELLENO_TEXTO,
        paddingVertical: 0.75 * ESCALA,
        justifyContent: v,
      }}
    >
      <Text
        style={{
          fontFamily: negrita ? "Helvetica-Bold" : "Helvetica",
          fontSize: tam,
          color: estilo.col ?? PALETA_SITIO.navy,
          textAlign: h,
          lineHeight: 1.1,
        }}
      >
        {texto}
      </Text>
    </View>
  );
}

function Casilla({ r, marcada, desde }: { r: Rango; marcada: boolean; desde: number }) {
  const k = caja(r, desde);
  const lado = 8.25 * ESCALA;
  const x = k.left + (k.width - lado) / 2;
  const y = k.top + (k.height - lado) / 2;
  return (
    <Svg style={{ position: "absolute", left: x, top: y, width: lado, height: lado }} viewBox="0 0 10 10">
      {marcada ? (
        <>
          <Rect x={0} y={0} width={10} height={10} rx={1.2} fill={PALETA_SITIO.primary} />
          <Polyline points="2.2,5.2 4.2,7.2 7.9,3" stroke={PALETA_SITIO.primaryForeground} strokeWidth={1.4} fill="none" />
        </>
      ) : (
        <Rect x={0.5} y={0.5} width={9} height={9} rx={1.2} stroke={PALETA_SITIO.muted} strokeWidth={1} fill="#FFFFFF" />
      )}
    </Svg>
  );
}

/**
 * Línea de firma dentro del recuadro «FIRMA APODERADO»: el recuadro queda en blanco para la firma
 * manuscrita y la línea marca dónde firmar, justo sobre el rótulo.
 */
function LineaFirma({ desde }: { desde: number }) {
  const k = caja(RECUADRO_FIRMA, desde);
  const margen = 14 * ESCALA;
  const y = k.top + k.height - 17 * ESCALA;
  return (
    <Svg
      style={{ position: "absolute", left: 0, top: 0, width: PAGINA.ancho, height: PAGINA.alto }}
      viewBox={`0 0 ${PAGINA.ancho} ${PAGINA.alto}`}
    >
      <Line x1={k.left + margen} x2={k.left + k.width - margen} y1={y} y2={y} stroke={PALETA_SITIO.border} strokeWidth={0.6} />
    </Svg>
  );
}

function PaginaPlanilla({
  ficha,
  logo,
  filas,
}: {
  ficha: FichaMatriculaModelo;
  logo: LogoPdf | null;
  filas: readonly [number, number];
}) {
  const [desde, hasta] = filas;
  const alto = (filaY[hasta] - filaY[desde - 1]) * ESCALA;
  const e = ficha.encabezado;
  const enc = CELDAS_ENCABEZADO;
  const est = ESTILO_ENCABEZADO;
  const noOficial = e.franja.includes(MARCA_NO_OFICIAL);
  return (
    <Page size={FORMATO_FICHA.size} orientation={FORMATO_FICHA.orientation} style={{ fontFamily: "Helvetica" }}>
      {/* Rellenos institucionales (paleta del sitio web: azul petróleo y petróleo suave) */}
      {RELLENOS.filter(([f]) => enPagina(f, filas)).map(([f1, c1, f2, c2, color], i) => {
        const bg =
          color === "verde"
            ? f1 === 5
              ? PALETA_SITIO.primarySoft
              : PALETA_SITIO.primary
            : color;
        return (
          <View
            key={`r${i}`}
            style={{ position: "absolute", ...caja([f1, c1, f2, c2], desde), backgroundColor: bg }}
          />
        );
      })}
      {/* Bordes */}
      <Svg
        style={{ position: "absolute", left: 0, top: 0, width: PAGINA.ancho, height: PAGINA.alto }}
        viewBox={`0 0 ${PAGINA.ancho} ${PAGINA.alto}`}
      >
        {LINEAS_H.filter(([b]) => b >= desde - 1 && b <= hasta).map(([b, c1, c2], i) => {
          const y = Y0 + (filaY[b] - filaY[desde - 1]) * ESCALA;
          return (
            <Line
              key={`h${i}`}
              x1={X0 + colX[c1 - 1] * ESCALA}
              x2={X0 + colX[c2] * ESCALA}
              y1={y}
              y2={y}
              stroke={PALETA_SITIO.border}
              strokeWidth={GROSOR}
            />
          );
        })}
        {LINEAS_V.map(([b, f1, f2], i) => {
          const a = Math.max(f1, desde);
          const z = Math.min(f2, hasta);
          if (a > z) return null;
          const x = X0 + colX[b] * ESCALA;
          return (
            <Line
              key={`v${i}`}
              x1={x}
              x2={x}
              y1={Y0 + (filaY[a - 1] - filaY[desde - 1]) * ESCALA}
              y2={Y0 + (filaY[z] - filaY[desde - 1]) * ESCALA}
              stroke={PALETA_SITIO.border}
              strokeWidth={GROSOR}
            />
          );
        })}
      </Svg>
      {/* Rótulos fijos de la planilla */}
      {ROTULOS.filter((r) => enPagina(r.r[0], filas)).map((r, i) => (
        <TextoCelda
          key={`t${i}`}
          r={r.r}
          texto={r.t}
          desde={desde}
          estilo={FILAS_SECCION.has(r.r[0]) ? { ...r, col: PALETA_SITIO.primaryForeground } : r}
        />
      ))}
      {/* Encabezado del colegio (solo primera página) */}
      {desde === 1 && (
        <>
          <TextoCelda
            r={enc.B1.r}
            anchoExtra={[1, 2, 1, 6]}
            texto={e.nombre}
            desde={desde}
            estilo={{ ...est.B1, ...enc.B1, b: true, col: PALETA_SITIO.primaryForeground }}
          />
          <TextoCelda
            r={enc.B2.r}
            anchoExtra={[2, 2, 2, 3]}
            texto={e.direccion}
            desde={desde}
            estilo={{ ...est.B2, ...enc.B2, col: PALETA_SITIO.primarySoft }}
          />
          <TextoCelda
            r={enc.B3.r}
            anchoExtra={[3, 2, 3, 6]}
            texto={e.telefono}
            desde={desde}
            estilo={{ ...est.B3, ...enc.B3, col: PALETA_SITIO.primarySoft }}
          />
          <TextoCelda
            r={enc.D2.r}
            texto={e.titulo}
            desde={desde}
            estilo={{ ...est.D2, ...enc.D2, col: PALETA_SITIO.primaryForeground }}
          />
          <TextoCelda
            r={enc.A5.r}
            texto={e.franja}
            desde={desde}
            estilo={{ b: true, s: 9, h: "center", v: "center", col: PALETA_SITIO.navy }}
          />
          {logo && (
            <Image
              src={logo.src}
              style={{
                position: "absolute",
                left: X0 + LOGO.x * ESCALA,
                top: Y0 + filaY[LOGO.fila] * ESCALA,
                width: LOGO.lado * ESCALA,
                height: LOGO.lado * ESCALA,
                objectFit: "contain",
              }}
            />
          )}
        </>
      )}
      {/* Datos de la matrícula */}
      {(Object.keys(CELDAS_DATOS) as CeldaDato[])
        .filter((k) => enPagina(CELDAS_DATOS[k].r[0], filas))
        .map((k) => {
          const c = CELDAS_DATOS[k];
          return (
            <TextoCelda
              key={k}
              r={c.r}
              anchoExtra={DESBORDE_DATOS[k]}
              texto={ficha.datos[k] ?? ""}
              desde={desde}
              estilo={{ h: k in ALINEADAS_DERECHA ? "right" : c.h, v: c.v, s: 10 }}
            />
          );
        })}
      {/* Casillas */}
      {(Object.keys(CELDAS_CASILLAS) as (keyof typeof CELDAS_CASILLAS)[])
        .filter((k) => enPagina(CELDAS_CASILLAS[k].r[0], filas))
        .map((k) => (
          <Casilla key={k} r={CELDAS_CASILLAS[k].r} marcada={!!ficha.casillas[k]} desde={desde} />
        ))}
      {/* Firma manuscrita: espacio en blanco del recuadro «FIRMA APODERADO» y línea de firma */}
      {enPagina(RECUADRO_FIRMA[0], filas) && <LineaFirma desde={desde} />}
      {/* Marca en la segunda hoja, para que no se confunda suelta con una ficha oficial */}
      {desde > 1 && noOficial && (
        <Text
          style={{
            position: "absolute",
            left: X0,
            top: Y0 - 14,
            width: ANCHO_TOTAL * ESCALA,
            fontFamily: "Helvetica-Bold",
            fontSize: 8,
            color: PALETA_SITIO.primary,
            textAlign: "right",
          }}
        >
          {MARCA_NO_OFICIAL}
        </Text>
      )}
      {/* Pie de emisión, en el margen inferior (fuera de la planilla) */}
      {ficha.pie ? (
        <Text
          style={{
            position: "absolute",
            left: X0,
            top: Y0 + alto + 10,
            width: ANCHO_TOTAL * ESCALA,
            fontSize: 6,
            color: PALETA_SITIO.muted,
            textAlign: "right",
          }}
          render={({ pageNumber, totalPages }) => `${ficha.pie} · Página ${pageNumber} de ${totalPages}`}
        />
      ) : null}
    </Page>
  );
}

export function FichaMatriculaPaginas({ ficha, logo }: { ficha: FichaMatriculaModelo; logo: LogoPdf | null }) {
  return (
    <>
      {PAGINAS_FILAS.map((f) => (
        <PaginaPlanilla key={f[0]} ficha={ficha} logo={logo} filas={f} />
      ))}
    </>
  );
}

export function DocumentoFichaMatricula({
  fichas,
  logo,
  titulo,
}: {
  fichas: FichaMatriculaModelo[];
  logo: LogoPdf | null;
  titulo: string;
}) {
  return (
    <Document title={titulo} author="HorarioES" language="es-CL">
      {fichas.map((f, i) => (
        <FichaMatriculaPaginas key={i} ficha={f} logo={logo} />
      ))}
    </Document>
  );
}
