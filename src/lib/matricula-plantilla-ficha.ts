// Geometría de la Ficha de Matrícula de HorarioES, derivada de la planilla del establecimiento
// (Cuarto.xlsx, «FICHA MATRICULA ADMISIÓN», en src/lib/matricula-plantilla-cuarto.ts, que no se
// edita a mano). Se conservan columnas, rellenos verdes, bordes, rótulos, proporciones y los siete
// bloques; solo se agregan, con el mismo formato de la planilla:
//   - tres filas más en «PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE» (HorarioES admite seis;
//     la planilla trae tres), insertadas después de la fila 66;
//   - un recuadro de firma más alto (filas 104 a 106), con espacio en blanco amplio para la firma
//     manuscrita del apoderado.
// Las celdas se siguen nombrando como en la planilla (C74, B104…); este módulo traduce las filas
// de Excel a las filas de la ficha.
import * as base from "@/lib/matricula-plantilla-cuarto";
import type { Rango, Rotulo } from "@/lib/matricula-plantilla-cuarto";

export type { Rango, Rotulo } from "@/lib/matricula-plantilla-cuarto";
export {
  ANCHOS_HELVETICA,
  CELDAS_CASILLAS,
  CELDAS_ENCABEZADO,
  COLUMNAS_PT,
  ESTILO_ENCABEZADO,
  LOGO,
  PAGINA,
  VERDE,
  type CeldaCasilla,
} from "@/lib/matricula-plantilla-cuarto";

/** Personas autorizadas para retirar que admite HorarioES (y filas de la ficha). */
export const FILAS_AUTORIZADOS = 6;
/** Última fila de la tabla de autorizados en la planilla original (3 filas: 64 a 66). */
const ULTIMA_FILA_AUTORIZADOS = 66;
const FILAS_AGREGADAS = FILAS_AUTORIZADOS - 3;
/** Alto de cada fila agregada: el de la primera fila de autorizados de la planilla. */
const ALTO_FILA_AUTORIZADO = base.FILAS_PT[63];

/** Recuadro de firma: filas 104 a 106 de la planilla (NOMBRE APODERADO | FIRMA APODERADO). */
export const FILAS_FIRMA = [104, 106] as const;
/** Altos nuevos de las filas 104, 105 y 106 (la planilla usa 15,75 pt cada una). */
const ALTOS_FIRMA = [36, 36, 18] as const;

/** Fila de la ficha que corresponde a una fila de la planilla Excel. */
export function filaFicha(filaExcel: number): number {
  return filaExcel > ULTIMA_FILA_AUTORIZADOS ? filaExcel + FILAS_AGREGADAS : filaExcel;
}
const rango = ([f1, c1, f2, c2]: Rango): Rango => [filaFicha(f1), c1, filaFicha(f2), c2];

export const FILAS_PT: readonly number[] = (() => {
  const filas = base.FILAS_PT.map((h, i) => {
    const f = i + 1;
    return f >= FILAS_FIRMA[0] && f <= FILAS_FIRMA[1] ? ALTOS_FIRMA[f - FILAS_FIRMA[0]] : h;
  });
  filas.splice(ULTIMA_FILA_AUTORIZADOS, 0, ...Array<number>(FILAS_AGREGADAS).fill(ALTO_FILA_AUTORIZADO));
  return filas;
})();

export const RELLENOS: readonly [number, number, number, number, string][] = base.RELLENOS.map(
  ([f1, c1, f2, c2, color]) => [filaFicha(f1), c1, filaFicha(f2), c2, color],
);

/** Filas agregadas para los autorizados 4 a 6 (en filas de la ficha). */
const FILAS_NUEVAS = Array.from({ length: FILAS_AGREGADAS }, (_, i) => ULTIMA_FILA_AUTORIZADOS + 1 + i);

export const LINEAS_H: readonly [number, number, number][] = [
  ...base.LINEAS_H.map(([b, c1, c2]) => [filaFicha(b), c1, c2] as [number, number, number]),
  // Bordes inferiores de las filas agregadas, iguales a los de la tabla de autorizados.
  ...FILAS_NUEVAS.map((f) => [f, 2, 9] as [number, number, number]),
];

export const LINEAS_V: readonly [number, number, number][] = base.LINEAS_V.map(([b, f1, f2]) => [
  b,
  filaFicha(f1),
  // Los bordes verticales de la tabla de autorizados bajan hasta la última fila agregada.
  f2 === ULTIMA_FILA_AUTORIZADOS && f1 <= ULTIMA_FILA_AUTORIZADOS ? ULTIMA_FILA_AUTORIZADOS + FILAS_AGREGADAS : filaFicha(f2),
]);

export const ROTULOS: readonly Rotulo[] = base.ROTULOS.map((r) => ({ ...r, r: rango(r.r) }));

/** Celdas de nombre y teléfono de los autorizados 4 a 6 (agregadas a la planilla). */
const CELDAS_AUTORIZADOS_EXTRA = {
  AUT4_NOMBRE: { r: [67, 2, 67, 5], h: "left", v: "bottom" },
  AUT4_TELEFONO: { r: [67, 6, 67, 9], h: "left", v: "bottom" },
  AUT5_NOMBRE: { r: [68, 2, 68, 5], h: "left", v: "bottom" },
  AUT5_TELEFONO: { r: [68, 6, 68, 9], h: "left", v: "bottom" },
  AUT6_NOMBRE: { r: [69, 2, 69, 5], h: "left", v: "bottom" },
  AUT6_TELEFONO: { r: [69, 6, 69, 9], h: "left", v: "bottom" },
} as const;

type CeldaBase = keyof typeof base.CELDAS_DATOS;
export type CeldaDato = CeldaBase | keyof typeof CELDAS_AUTORIZADOS_EXTRA;

export const CELDAS_DATOS: Record<CeldaDato, { r: Rango; h: string; v: string }> = {
  ...(Object.fromEntries(
    (Object.keys(base.CELDAS_DATOS) as CeldaBase[]).map((k) => {
      const c = base.CELDAS_DATOS[k];
      return [k, { r: rango(c.r as Rango), h: c.h, v: c.v }];
    }),
  ) as Record<CeldaBase, { r: Rango; h: string; v: string }>),
  ...CELDAS_AUTORIZADOS_EXTRA,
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

/** Casillas con las filas de la ficha. */
export const CELDAS_CASILLAS_FICHA: Record<base.CeldaCasilla, { r: Rango }> = Object.fromEntries(
  (Object.keys(base.CELDAS_CASILLAS) as base.CeldaCasilla[]).map((k) => [k, { r: rango(base.CELDAS_CASILLAS[k].r as Rango) }]),
) as Record<base.CeldaCasilla, { r: Rango }>;

/** Recuadro de la firma manuscrita (columnas F a I, filas 104 a 106 de la planilla). */
export const RECUADRO_FIRMA: Rango = rango([104, 6, 106, 9]);
/** Recuadro del nombre del apoderado (columnas B a E). */
export const RECUADRO_NOMBRE: Rango = rango([104, 2, 106, 5]);

/** Primera fila de la segunda página: «PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE». */
export const PRIMERA_FILA_PAGINA_2 = 61;
