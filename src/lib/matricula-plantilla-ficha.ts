// Geometría de la Ficha de Matrícula de HorarioES, derivada de la planilla del establecimiento
// (Cuarto.xlsx, «FICHA MATRICULA ADMISIÓN», en src/lib/matricula-plantilla-cuarto.ts, que no se
// edita a mano). Se conservan columnas, rellenos verdes, bordes, rótulos, proporciones y los siete
// bloques. Para que la ficha muestre todos los datos que guarda HorarioES se agregan, con el mismo
// formato de la planilla y dentro de su bloque:
//   - «DETALLE» del proceso judicial (después de la fila 52);
//   - tres filas más de «PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE» (HorarioES admite seis;
//     la planilla trae tres), después de la fila 66;
//   - «APODERADO TITULAR» (nombre, parentesco, RUN, teléfono y correo) en el bloque de padres,
//     después de la fila 88;
//   - la casilla de la declaración PEI/RICE/SAE (como las demás autorizaciones);
//   - un recuadro de firma más alto (filas 104 a 106) para la firma manuscrita del apoderado.
// Las celdas se siguen nombrando como en la planilla (C74, B104…); este módulo traduce las filas
// de Excel a las filas de la ficha.
import * as base from "@/lib/matricula-plantilla-cuarto";
import type { Rango, Rotulo } from "@/lib/matricula-plantilla-cuarto";

export type { Rango, Rotulo } from "@/lib/matricula-plantilla-cuarto";
export {
  ANCHOS_HELVETICA,
  CELDAS_ENCABEZADO,
  COLUMNAS_PT,
  ESTILO_ENCABEZADO,
  LOGO,
  PAGINA,
  VERDE,
} from "@/lib/matricula-plantilla-cuarto";

/** Personas autorizadas para retirar que admite HorarioES (y filas de la ficha). */
export const FILAS_AUTORIZADOS = 6;

/** Filas agregadas a la planilla: después de qué fila de Excel y con qué altos (pt). */
const INSERCIONES: readonly { despues: number; altos: readonly number[] }[] = [
  { despues: 52, altos: [15.75] }, // detalle del proceso judicial
  { despues: 66, altos: Array(FILAS_AUTORIZADOS - 3).fill(base.FILAS_PT[63]) }, // autorizados 4 a 6
  { despues: 88, altos: [8.25, 15.75] }, // separación + apoderado titular
];

/** Recuadro de firma: filas 104 a 106 de la planilla (NOMBRE APODERADO | FIRMA APODERADO). */
export const FILAS_FIRMA = [104, 106] as const;
/** Altos nuevos de las filas 104, 105 y 106 (la planilla usa 15,75 pt cada una). */
const ALTOS_FIRMA = [36, 36, 18] as const;

/** Fila de la ficha que corresponde a una fila de la planilla Excel. */
export function filaFicha(filaExcel: number): number {
  return INSERCIONES.reduce((f, i) => (i.despues < filaExcel ? f + i.altos.length : f), filaExcel);
}
/** Fila de la ficha de la k-ésima fila (1…) agregada después de la fila de Excel indicada. */
function filaAgregada(despues: number, k: number): number {
  return filaFicha(despues) + k;
}
const rango = ([f1, c1, f2, c2]: Rango): Rango => [filaFicha(f1), c1, filaFicha(f2), c2];

export const FILAS_PT: readonly number[] = (() => {
  const filas: number[] = [];
  base.FILAS_PT.forEach((h, i) => {
    const f = i + 1;
    filas.push(f >= FILAS_FIRMA[0] && f <= FILAS_FIRMA[1] ? ALTOS_FIRMA[f - FILAS_FIRMA[0]] : h);
    for (const ins of INSERCIONES) if (ins.despues === f) filas.push(...ins.altos);
  });
  return filas;
})();

export const RELLENOS: readonly [number, number, number, number, string][] = base.RELLENOS.map(
  ([f1, c1, f2, c2, color]) => [filaFicha(f1), c1, filaFicha(f2), c2, color],
);

const AUTORIZADOS_NUEVOS = [1, 2, 3].map((k) => filaAgregada(66, k));
const FILA_DETALLE_JUDICIAL = filaAgregada(52, 1);
const FILA_APODERADO = filaAgregada(88, 2);
const ULTIMA_FILA_AUTORIZADOS = AUTORIZADOS_NUEVOS[AUTORIZADOS_NUEVOS.length - 1];

type Linea = [number, number, number];

export const LINEAS_H: readonly Linea[] = [
  ...base.LINEAS_H.map(([b, c1, c2]) => [filaFicha(b), c1, c2] as Linea),
  // Bordes inferiores de las filas agregadas, iguales a los de su bloque.
  ...AUTORIZADOS_NUEVOS.map((f) => [f, 2, 9] as Linea),
  [FILA_DETALLE_JUDICIAL, 2, 9],
  [FILA_APODERADO, 2, 9],
];

export const LINEAS_V: readonly Linea[] = [
  ...base.LINEAS_V.map(([b, f1, f2]) => [
    b,
    filaFicha(f1),
    // Los bordes verticales de la tabla de autorizados bajan hasta la última fila agregada.
    f2 === 66 && f1 <= 66 ? ULTIMA_FILA_AUTORIZADOS : filaFicha(f2),
  ] as Linea),
  // Separador rótulo | dato de las filas agregadas (como «NOMBRE COMPLETO»).
  [2, FILA_DETALLE_JUDICIAL, FILA_DETALLE_JUDICIAL],
  [2, FILA_APODERADO, FILA_APODERADO],
  // Columna de la casilla de la declaración PEI/RICE/SAE (como las autorizaciones).
  [8, filaFicha(100), filaFicha(103)],
];

const DECLARACION = "DECLARO RECIBIR, CONOCER Y ADHERIRME";

export const ROTULOS: readonly Rotulo[] = [
  ...base.ROTULOS.map((r) => ({
    ...r,
    // La declaración deja libre la columna I para su casilla.
    r: r.t.startsWith(DECLARACION) ? rango([r.r[0], r.r[1], r.r[2], 8]) : rango(r.r),
  })),
  { r: [FILA_DETALLE_JUDICIAL, 2, FILA_DETALLE_JUDICIAL, 2], t: "DETALLE", b: false, s: 10, col: null, h: "left", v: "bottom", w: false },
  { r: [FILA_APODERADO, 2, FILA_APODERADO, 2], t: "APODERADO TITULAR", b: false, s: 10, col: null, h: "left", v: "bottom", w: false },
];

type Celda = { r: Rango; h: string; v: string };

/** Celdas agregadas a la planilla (en filas de la ficha). */
const CELDAS_EXTRA = {
  AUT4_NOMBRE: { r: [AUTORIZADOS_NUEVOS[0], 2, AUTORIZADOS_NUEVOS[0], 5], h: "left", v: "bottom" },
  AUT4_TELEFONO: { r: [AUTORIZADOS_NUEVOS[0], 6, AUTORIZADOS_NUEVOS[0], 9], h: "left", v: "bottom" },
  AUT5_NOMBRE: { r: [AUTORIZADOS_NUEVOS[1], 2, AUTORIZADOS_NUEVOS[1], 5], h: "left", v: "bottom" },
  AUT5_TELEFONO: { r: [AUTORIZADOS_NUEVOS[1], 6, AUTORIZADOS_NUEVOS[1], 9], h: "left", v: "bottom" },
  AUT6_NOMBRE: { r: [AUTORIZADOS_NUEVOS[2], 2, AUTORIZADOS_NUEVOS[2], 5], h: "left", v: "bottom" },
  AUT6_TELEFONO: { r: [AUTORIZADOS_NUEVOS[2], 6, AUTORIZADOS_NUEVOS[2], 9], h: "left", v: "bottom" },
  JUDICIAL_DETALLE: { r: [FILA_DETALLE_JUDICIAL, 3, FILA_DETALLE_JUDICIAL, 9], h: "left", v: "bottom" },
  // «OTRO» de con quién vive: bajo las casillas, en la fila libre 58 de la planilla.
  VIVE_OTRO: { r: rango([58, 5, 58, 9]), h: "right", v: "center" },
  APODERADO_TITULAR: { r: [FILA_APODERADO, 3, FILA_APODERADO, 9], h: "left", v: "bottom" },
} satisfies Record<string, Celda>;

type CeldaBase = keyof typeof base.CELDAS_DATOS;
export type CeldaDato = CeldaBase | keyof typeof CELDAS_EXTRA;

export const CELDAS_DATOS: Record<CeldaDato, Celda> = {
  ...(Object.fromEntries(
    (Object.keys(base.CELDAS_DATOS) as CeldaBase[]).map((k) => {
      const c = base.CELDAS_DATOS[k];
      return [k, { r: rango(c.r as Rango), h: c.h, v: c.v }];
    }),
  ) as Record<CeldaBase, Celda>),
  ...CELDAS_EXTRA,
};

/** Nombre y teléfono de cada fila de autorizados, en orden (1 a 6). */
export const CELDAS_AUTORIZADOS: readonly (readonly [CeldaDato, CeldaDato])[] = [
  ["B64", "F64"],
  ["B65", "F65"],
  ["B66", "F66"],
  ["AUT4_NOMBRE", "AUT4_TELEFONO"],
  ["AUT5_NOMBRE", "AUT5_TELEFONO"],
  ["AUT6_NOMBRE", "AUT6_TELEFONO"],
];

export type CeldaCasilla = base.CeldaCasilla | "PEI";
/** Casillas con las filas de la ficha (más la de la declaración PEI/RICE/SAE). */
export const CELDAS_CASILLAS_FICHA: Record<CeldaCasilla, { r: Rango }> = {
  ...(Object.fromEntries(
    (Object.keys(base.CELDAS_CASILLAS) as base.CeldaCasilla[]).map((k) => [
      k,
      { r: rango(base.CELDAS_CASILLAS[k].r as Rango) },
    ]),
  ) as Record<base.CeldaCasilla, { r: Rango }>),
  PEI: { r: rango([100, 9, 103, 9]) },
};

/** Recuadro de la firma manuscrita (columnas F a I, filas 104 a 106 de la planilla). */
export const RECUADRO_FIRMA: Rango = rango([104, 6, 106, 9]);
/** Recuadro del nombre del apoderado (columnas B a E). */
export const RECUADRO_NOMBRE: Rango = rango([104, 2, 106, 5]);

/** Primera fila de la segunda página: «PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE». */
export const PRIMERA_FILA_PAGINA_2 = filaFicha(61);
