// GENERADO desde la hoja en blanco «16» de Cuarto.xlsx (ficha de matrícula del establecimiento)
// con scripts/ficha-matricula/generar_plantilla.py. Solo geometría, rellenos, bordes y rótulos: sin datos de
// estudiantes. No editar a mano: regenerar si cambia la planilla.
// Unidades: anchos y altos en puntos (Arial 10: 7 px por carácter + 5 px; 1 px = 0,75 pt).
// Filas y columnas numeradas desde 1, como en Excel. Bordes: [borde, desde, hasta].

export const COLUMNAS_PT: readonly number[] = [25.5, 102.75, 74.25, 72.0, 72.0, 106.5, 73.5, 89.25, 72.0];
export const FILAS_PT: readonly number[] = [34.5, 15.75, 15.75, 15.75, 15.75, 15.75, 15.75, 9.0, 15.75, 9.0, 15.75, 7.5, 15.75, 9.0, 15.75, 7.5, 15.75, 15.0, 12.0, 8.25, 15.75, 7.5, 15.75, 8.25, 15.75, 9.75, 15.0, 9.0, 15.75, 15.75, 12.0, 9.75, 16.5, 9.75, 15.0, 9.75, 14.25, 8.25, 15.0, 9.75, 6.0, 15.75, 15.75, 12.0, 9.75, 16.5, 9.75, 15.0, 9.75, 14.25, 8.25, 15.75, 10.5, 15.75, 9.75, 17.25, 17.25, 12.0, 17.25, 9.75, 17.25, 9.0, 17.25, 17.25, 15.75, 16.5, 11.25, 11.25, 11.25, 15.75, 6.75, 15.75, 7.5, 15.75, 7.5, 15.75, 8.25, 15.75, 6.75, 15.75, 9.0, 15.75, 10.5, 15.75, 8.25, 15.75, 8.25, 15.75, 15.75, 15.75, 15.75, 15.75, 8.25, 15.75, 8.25, 15.75, 9.75, 15.75, 15.75, 15.75, 15.75, 15.75, 15.75, 15.75, 15.75, 15.75];
/** Página de la planilla: Carta vertical, márgenes 0,25" laterales y 0,75" arriba/abajo, centrada, ajustada a 1 página. */
export const PAGINA = { ancho: 612, alto: 792, margenX: 18, margenY: 54 } as const;
export const VERDE = "#34A853";

export type Rango = readonly [number, number, number, number];
export interface Rotulo {
  r: Rango;
  t: string;
  b: boolean;
  s: number;
  col: string | null;
  h: string;
  v: string;
  w: boolean;
}
export const RELLENOS: readonly [number, number, number, number, string][] = [[1, 1, 1, 9, "verde"], [2, 1, 2, 9, "verde"], [3, 1, 3, 9, "verde"], [4, 1, 4, 9, "verde"], [5, 1, 5, 9, "verde"], [7, 1, 7, 9, "verde"], [19, 2, 19, 9, "verde"], [31, 2, 31, 9, "verde"], [44, 2, 44, 9, "verde"], [61, 2, 61, 9, "verde"], [70, 2, 70, 9, "verde"], [90, 2, 90, 9, "verde"]];
export const LINEAS_H: readonly [number, number, number][] = [[7, 2, 9], [9, 2, 9], [11, 2, 9], [13, 2, 9], [15, 2, 9], [17, 2, 9], [19, 2, 9], [21, 2, 9], [23, 2, 9], [25, 2, 9], [27, 2, 9], [29, 2, 9], [31, 2, 9], [33, 2, 9], [35, 2, 9], [37, 2, 9], [39, 2, 9], [42, 2, 9], [46, 2, 9], [48, 2, 9], [50, 2, 6], [52, 2, 9], [54, 2, 9], [57, 2, 9], [59, 2, 9], [61, 2, 9], [63, 2, 9], [64, 2, 9], [65, 2, 9], [66, 2, 9], [70, 2, 9], [72, 2, 9], [74, 2, 9], [76, 2, 9], [78, 2, 9], [80, 2, 9], [82, 2, 9], [84, 2, 9], [86, 2, 9], [88, 2, 9], [92, 2, 9], [94, 2, 9], [96, 2, 9], [98, 2, 9], [99, 2, 9], [103, 2, 9], [106, 2, 9]];
export const LINEAS_V: readonly [number, number, number][] = [[1, 63, 66], [1, 100, 106], [2, 9, 9], [2, 11, 11], [2, 13, 13], [2, 15, 15], [2, 17, 17], [2, 21, 21], [2, 35, 35], [2, 74, 74], [2, 76, 76], [2, 78, 78], [2, 80, 80], [2, 82, 82], [2, 84, 84], [2, 86, 86], [2, 88, 88], [3, 37, 37], [3, 39, 39], [3, 42, 42], [4, 11, 11], [4, 17, 17], [4, 21, 21], [4, 23, 23], [4, 25, 25], [4, 27, 27], [4, 29, 29], [4, 35, 35], [4, 37, 37], [4, 39, 39], [4, 42, 42], [4, 56, 57], [5, 29, 29], [5, 46, 46], [5, 50, 50], [5, 63, 66], [5, 72, 88], [5, 104, 106], [6, 11, 11], [6, 17, 17], [6, 21, 21], [6, 23, 23], [6, 25, 25], [6, 27, 27], [6, 29, 29], [6, 35, 35], [6, 37, 37], [6, 39, 39], [6, 42, 42], [6, 46, 46], [6, 48, 48], [6, 54, 54], [6, 59, 59], [6, 76, 76], [6, 78, 78], [6, 80, 80], [6, 82, 82], [6, 84, 84], [6, 86, 86], [6, 88, 88], [7, 46, 46], [7, 48, 48], [7, 52, 52], [8, 92, 92], [8, 94, 94], [8, 96, 96], [8, 98, 98], [9, 63, 66], [9, 100, 106]];
export const ROTULOS: readonly Rotulo[] = [
{
"r": [
7,
2,
7,
9
],
"t": "ANTECEDENTES ESTUDIANTE",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
9,
2,
9,
2
],
"t": "NOMBRE COMPLETO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
11,
2,
11,
2
],
"t": "RUT",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
11,
5,
11,
6
],
"t": "FECHA NACIMIENTO",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
13,
2,
13,
2
],
"t": "DOMICILIO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
15,
2,
15,
2
],
"t": "COMUNA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
17,
2,
17,
2
],
"t": "FONO CONTACTO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "center",
"w": false
},
{
"r": [
17,
5,
17,
6
],
"t": "NACIONALIDAD",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "center",
"w": false
},
{
"r": [
19,
2,
19,
9
],
"t": "ANTECEDENTES DE SALUD DEL ESTUDIANTE",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
21,
3,
21,
4
],
"t": "ALERGIAS",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
21,
6,
21,
6
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
23,
2,
23,
4
],
"t": "TOMA ALGÚN MEDICAMENTO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
23,
6,
23,
6
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
25,
2,
25,
4
],
"t": "ENFERMEDAD CRÓNICA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
25,
6,
25,
6
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
27,
2,
27,
4
],
"t": "DIAGNÓSTICO MÉDICO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
27,
6,
27,
6
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
29,
2,
29,
4
],
"t": "IMPEDIMENTO PARA REALIZAR EDUCACIÓN FÍSICA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
29,
6,
29,
6
],
"t": "MOTIVO",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
31,
2,
31,
9
],
"t": "ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
33,
2,
33,
3
],
"t": "ESTABLECIMIENTO DE PROCEDENCIA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
35,
2,
35,
2
],
"t": "AÑO DE INGRESO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
35,
5,
35,
6
],
"t": "ESTUDIANTE NUEVO/A",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
37,
2,
37,
3
],
"t": "¿HAS REPETIDO DE CURSO?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
37,
5,
37,
6
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
39,
2,
39,
3
],
"t": "¿REQUIERE APOYO PIE?",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
39,
5,
39,
6
],
"t": "DIAGNÓSTICO",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
40,
7,
41,
7
],
"t": "SI",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
40,
8,
41,
8
],
"t": "NO",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
40,
9,
41,
9
],
"t": "EN TRÁMITE",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
42,
2,
42,
3
],
"t": "ENTREGA CARPETA PIE",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
42,
5,
42,
6
],
"t": "TIENE CREDENCIAL DE DISCAPACIDAD",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
44,
2,
44,
9
],
"t": "ANTECEDENTES SOCIECONÓMICOS DEL ESTUDIANTE",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
46,
2,
46,
5
],
"t": "REQUIERE MOVILIZACIÓN RURAL POR SUBVENCIÓN DEL ESTADO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
46,
7,
46,
7
],
"t": "SECTOR",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
48,
2,
48,
5
],
"t": "SE RECONOCE CON ASCENDENCIA INDÍGENA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
48,
7,
48,
7
],
"t": "¿CÚAL?",
"b": false,
"s": 10.0,
"col": null,
"h": "right",
"v": "bottom",
"w": false
},
{
"r": [
50,
2,
50,
5
],
"t": "TIENE CERTIFICADO DE CALIDAD INDÍGENA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
52,
2,
52,
7
],
"t": "EXISTE UN PROCESO JUDICIAL VIGENTE VINCULADO DIRECTAMENTE AL ESTUDIANTE",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
54,
2,
54,
6
],
"t": "AL TERMINO DE JORNADA ESCOLAR, EL ESTUDIANTE SE RETIRARÁ DEL ESTABLECIMIENTO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
56,
2,
57,
4
],
"t": "CON QUIÉN VIVE EL ESTUDIANTE EN CASA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "center",
"w": false
},
{
"r": [
56,
5,
56,
5
],
"t": "PADRE",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
56,
6,
56,
6
],
"t": "MADRE",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
56,
7,
56,
7
],
"t": "ABUELO/A",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
56,
8,
56,
8
],
"t": "TÍOS / TÍAS",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
56,
9,
56,
9
],
"t": "OTRO",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
59,
2,
59,
6
],
"t": "QUE MODALIDAD DE ALMUERZO TENDRÁ EL ESTUDIANTE",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
61,
2,
61,
9
],
"t": "PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
63,
2,
63,
5
],
"t": "NOMBRE COMPLETO",
"b": true,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
63,
6,
63,
9
],
"t": "NUMERO DE TELÉFONO",
"b": true,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
70,
2,
70,
9
],
"t": "ANTECEDENTES PADRES/ APODERADOS/ TUTOR LEGAL",
"b": true,
"s": 10.0,
"col": null,
"h": "left",
"v": "center",
"w": false
},
{
"r": [
72,
3,
72,
5
],
"t": "DATOS DE LA MADRE",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
72,
6,
72,
9
],
"t": "DATOS DEL PADRE",
"b": false,
"s": 10.0,
"col": null,
"h": "center",
"v": "bottom",
"w": false
},
{
"r": [
74,
2,
74,
2
],
"t": "NOMBRE COMPLETO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
74,
6,
74,
6
],
"t": "NOMBRE COMPLETO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
76,
2,
76,
2
],
"t": "RUT",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
76,
6,
76,
6
],
"t": "RUT",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
78,
2,
78,
2
],
"t": "FECHA NACIMIENTO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
78,
6,
78,
6
],
"t": "FECHA NACIMIENTO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
80,
2,
80,
2
],
"t": "PROFESIÓN U OFICIO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
80,
6,
80,
6
],
"t": "PROFESIÓN U OFICIO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
82,
2,
82,
2
],
"t": "NIVEL EDUCACIONAL",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
82,
6,
82,
6
],
"t": "NIVEL EDUCACIONAL",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
84,
2,
84,
2
],
"t": "DIRECCIÓN",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
84,
6,
84,
6
],
"t": "DIRECCIÓN",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
86,
2,
86,
2
],
"t": "TELÉFONO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
86,
6,
86,
6
],
"t": "TELÉFONO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
88,
2,
88,
2
],
"t": "CORREO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
88,
6,
88,
6
],
"t": "CORREO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
90,
2,
90,
9
],
"t": "AUTORIZACIONES",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
92,
2,
92,
8
],
"t": "ACEPTO Y AUTORIZO QUE SE TOMEN FOTOGRAFÍAS Y VIDEOS CON FINES PEDAGÓGICOS, ARTÍSTICOS Y/ CULTURALES",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
94,
2,
94,
8
],
"t": "AUTORIZO QUE MI PUPILO PARTICIPE EN SALIDAS PEDÁGOGICAS DENTRO DE LA COMUNA, CON FINES PEDAGÓGICOS",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
96,
2,
96,
8
],
"t": "AUTORIZO QUE MI PUPILO A PARTICIPAR DE LOS PROCESOS DE VACUNACIÓN OBLIGATORIOS POR EL CESFAM COMUNAL",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
98,
2,
98,
8
],
"t": "AUTORIZO QUE UN ESPECIALISTA (FONOAUDIÓLOGO, PSICÓLOGO, ED. DIFERENCIAL APLIQUE ALGUNA EVALUACIÓN NECESARIA",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
100,
2,
103,
9
],
"t": "DECLARO RECIBIR, CONOCER Y ADHERIRME AL PROYECTO EDUCATIVO INSTITUCIONAL (PEI), REGLAMENTO INTERNO DE CONVIVENCIA ESCOLAR (RICE), Y EL PROCESO DE POSTULACIÓN COMO ESTUDIANTE NUEVO AL ESTABLECIMIENTO EDUCACIONAL, COMO ES EL CASO DEL SISTEMA DE ADMISIÓN ESCOLAR (SAE)",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "center",
"w": true
},
{
"r": [
104,
2,
106,
5
],
"t": "NOMBRE APODERADO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
},
{
"r": [
104,
6,
106,
9
],
"t": "FIRMA APODERADO",
"b": false,
"s": 10.0,
"col": null,
"h": "left",
"v": "bottom",
"w": false
}
];
/* B104 no existe en Cuarto.xlsx (allí el nombre del apoderado se escribe a mano sobre «NOMBRE
   APODERADO»): se agrega para que la ficha impresa identifique al apoderado titular. */
/** Celdas del encabezado que se llenan con los datos del colegio. */
export const CELDAS_ENCABEZADO = {"A1": {"r": [1, 1, 1, 1], "h": "left", "v": "bottom"}, "B1": {"r": [1, 2, 1, 2], "h": "left", "v": "bottom"}, "B2": {"r": [2, 2, 2, 2], "h": "left", "v": "center"}, "B3": {"r": [3, 2, 3, 2], "h": "left", "v": "center"}, "D2": {"r": [2, 4, 2, 7], "h": "center", "v": "center"}, "A5": {"r": [5, 1, 5, 9], "h": "center", "v": "bottom"}} as const;
export const ESTILO_ENCABEZADO = {"A1": {"b": false, "s": 10.0, "col": null}, "B1": {"b": false, "s": 10.0, "col": "#FFFF00"}, "B2": {"b": true, "s": 10.0, "col": "#FFFF00"}, "B3": {"b": true, "s": 10.0, "col": "#FFFF00"}, "D2": {"b": true, "s": 15.0, "col": "#FFFFFF"}} as const;
/** Logo: celda de anclaje (0 = primera), lado y posición horizontal «x» en puntos. */
export const LOGO = {"col": 7, "fila": 0, "lado": 105.0, "x": 582.75} as const;
/** Celdas que reciben datos de la matrícula (rango y alineación de la planilla). */
export const CELDAS_DATOS = {"C9": {"r": [9, 3, 9, 9], "h": "left", "v": "bottom"}, "C11": {"r": [11, 3, 11, 4], "h": "left", "v": "bottom"}, "G11": {"r": [11, 7, 11, 9], "h": "left", "v": "bottom"}, "C13": {"r": [13, 3, 13, 9], "h": "left", "v": "bottom"}, "C15": {"r": [15, 3, 15, 9], "h": "left", "v": "bottom"}, "C17": {"r": [17, 3, 17, 3], "h": "left", "v": "center"}, "G17": {"r": [17, 7, 17, 9], "h": "left", "v": "center"}, "B21": {"r": [21, 2, 21, 2], "h": "left", "v": "bottom"}, "G21": {"r": [21, 7, 21, 9], "h": "left", "v": "bottom"}, "G23": {"r": [23, 7, 23, 9], "h": "left", "v": "bottom"}, "G25": {"r": [25, 7, 25, 9], "h": "left", "v": "bottom"}, "G27": {"r": [27, 7, 27, 9], "h": "left", "v": "bottom"}, "E29": {"r": [29, 5, 29, 5], "h": "left", "v": "bottom"}, "G29": {"r": [29, 7, 29, 9], "h": "left", "v": "bottom"}, "D33": {"r": [33, 4, 33, 4], "h": "left", "v": "bottom"}, "C35": {"r": [35, 3, 35, 4], "h": "left", "v": "bottom"}, "G35": {"r": [35, 7, 35, 9], "h": "left", "v": "bottom"}, "D37": {"r": [37, 4, 37, 4], "h": "left", "v": "bottom"}, "G37": {"r": [37, 7, 37, 9], "h": "left", "v": "bottom"}, "D39": {"r": [39, 4, 39, 4], "h": "left", "v": "bottom"}, "G39": {"r": [39, 7, 39, 9], "h": "left", "v": "bottom"}, "D42": {"r": [42, 4, 42, 4], "h": "left", "v": "bottom"}, "F46": {"r": [46, 6, 46, 6], "h": "left", "v": "bottom"}, "H46": {"r": [46, 8, 46, 9], "h": "left", "v": "bottom"}, "F48": {"r": [48, 6, 48, 6], "h": "right", "v": "bottom"}, "H48": {"r": [48, 8, 48, 9], "h": "left", "v": "bottom"}, "F50": {"r": [50, 6, 50, 6], "h": "left", "v": "bottom"}, "H52": {"r": [52, 8, 52, 9], "h": "left", "v": "bottom"}, "G54": {"r": [54, 7, 54, 9], "h": "left", "v": "bottom"}, "G59": {"r": [59, 7, 59, 9], "h": "left", "v": "bottom"}, "B64": {"r": [64, 2, 64, 5], "h": "left", "v": "bottom"}, "F64": {"r": [64, 6, 64, 9], "h": "left", "v": "bottom"}, "B65": {"r": [65, 2, 65, 5], "h": "left", "v": "bottom"}, "F65": {"r": [65, 6, 65, 9], "h": "left", "v": "bottom"}, "B66": {"r": [66, 2, 66, 5], "h": "left", "v": "bottom"}, "F66": {"r": [66, 6, 66, 9], "h": "left", "v": "bottom"}, "C74": {"r": [74, 3, 74, 5], "h": "left", "v": "bottom"}, "G74": {"r": [74, 7, 74, 9], "h": "left", "v": "bottom"}, "C76": {"r": [76, 3, 76, 5], "h": "left", "v": "bottom"}, "G76": {"r": [76, 7, 76, 9], "h": "left", "v": "bottom"}, "C78": {"r": [78, 3, 78, 5], "h": "left", "v": "bottom"}, "G78": {"r": [78, 7, 78, 9], "h": "left", "v": "bottom"}, "C80": {"r": [80, 3, 80, 5], "h": "left", "v": "bottom"}, "G80": {"r": [80, 7, 80, 9], "h": "left", "v": "bottom"}, "C82": {"r": [82, 3, 82, 5], "h": "left", "v": "bottom"}, "G82": {"r": [82, 7, 82, 9], "h": "left", "v": "bottom"}, "C84": {"r": [84, 3, 84, 5], "h": "left", "v": "bottom"}, "G84": {"r": [84, 7, 84, 9], "h": "left", "v": "bottom"}, "C86": {"r": [86, 3, 86, 5], "h": "left", "v": "bottom"}, "G86": {"r": [86, 7, 86, 9], "h": "left", "v": "bottom"}, "C88": {"r": [88, 3, 88, 5], "h": "left", "v": "bottom"}, "G88": {"r": [88, 7, 88, 9], "h": "left", "v": "bottom"}, "B104": {"r": [104, 2, 105, 5], "h": "left", "v": "center"}} as const;
export type CeldaDato = keyof typeof CELDAS_DATOS;
/** Casillas de verificación de la planilla (TRUE/FALSE en Excel). */
export const CELDAS_CASILLAS = {"G42": {"r": [42, 7, 42, 7], "h": "left", "v": "bottom"}, "H42": {"r": [42, 8, 42, 8], "h": "left", "v": "bottom"}, "I42": {"r": [42, 9, 42, 9], "h": "left", "v": "bottom"}, "E57": {"r": [57, 5, 57, 5], "h": "left", "v": "bottom"}, "F57": {"r": [57, 6, 57, 6], "h": "left", "v": "bottom"}, "G57": {"r": [57, 7, 57, 7], "h": "left", "v": "bottom"}, "H57": {"r": [57, 8, 57, 8], "h": "left", "v": "bottom"}, "I57": {"r": [57, 9, 57, 9], "h": "left", "v": "bottom"}, "I92": {"r": [92, 9, 92, 9], "h": "left", "v": "bottom"}, "I94": {"r": [94, 9, 94, 9], "h": "left", "v": "bottom"}, "I96": {"r": [96, 9, 96, 9], "h": "left", "v": "bottom"}, "I98": {"r": [98, 9, 98, 9], "h": "left", "v": "bottom"}} as const;
export type CeldaCasilla = keyof typeof CELDAS_CASILLAS;
/** Anchos de Helvetica (métrica de Arial) por 1000 unidades, caracteres 32 a 126. */
export const ANCHOS_HELVETICA = {"Helvetica": [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584], "Helvetica-Bold": [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]} as const;
