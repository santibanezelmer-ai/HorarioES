# Genera src/lib/matricula-plantilla-cuarto.ts desde la hoja en blanco «16» de Cuarto.xlsx.
# Solo geometría y rótulos (sin datos de estudiantes). Uso:
#   python3 -I scripts/ficha-matricula/generar_plantilla.py <Cuarto.xlsx> src/lib/matricula-plantilla-cuarto.ts scripts/ficha-matricula/anchos-helvetica.json
import sys, json, math
import openpyxl
from openpyxl.utils import get_column_letter as L

xlsx, salida = sys.argv[1], sys.argv[2]
ws = openpyxl.load_workbook(xlsx)["16"]
NC, NR = 9, 106
DINAMICAS = {"A1", "B1", "B2", "B3", "D2", "B21"}  # número, nombre, dirección, teléfono y título del colegio

def ancho_pt(w):  # ancho Excel (caracteres) → puntos, fuente Arial 10 (7 px por carácter + 5 px)
    return round((math.trunc(w * 7 + 5)) * 0.75, 2)

cols = [ancho_pt(ws.column_dimensions[L(c)].width or 8.43) for c in range(1, NC + 1)]
filas = [round(ws.row_dimensions[r].height or 15.75, 2) for r in range(1, NR + 1)]

merged = [(m.min_row, m.min_col, m.max_row, m.max_col) for m in ws.merged_cells.ranges
          if m.min_row <= NR and m.min_col <= NC]
def rango(r, c):
    for (r1, c1, r2, c2) in merged:
        if r1 <= r <= r2 and c1 <= c <= c2:
            return (r1, c1, r2, min(c2, NC))
    return (r, c, r, c)

def color_relleno(f):
    if not f or f.fill_type != "solid":
        return None
    fg = f.fgColor
    if fg.type == "theme" and fg.theme == 7:
        return "verde"
    if fg.type == "rgb" and isinstance(fg.rgb, str) and fg.rgb not in ("00000000", "FFFFFFFF"):
        return "#" + fg.rgb[-6:]
    return None

def color_fuente(c):
    col = c.font.color
    if col is None or col.type != "rgb" or not isinstance(col.rgb, str):
        return None
    v = col.rgb[-6:]
    return None if v == "000000" else "#" + v

# Rellenos por celda, fusionando tramos horizontales
rellenos = []
for r in range(1, NR + 1):
    c = 1
    while c <= NC:
        r1, c1, r2, c2m = rango(r, c)
        col = color_relleno(ws.cell(r1, c1).fill)  # una celda combinada toma el relleno de su esquina
        if col:
            c2 = c
            while c2 + 1 <= NC and color_relleno(ws.cell(*rango(r, c2 + 1)[:2]).fill) == col:
                c2 += 1
            rellenos.append([r, c, r, c2, col])
            c = c2 + 1
        else:
            c += 1

# Bordes: segmentos sobre la grilla (fila/columna de borde, 0 = antes de la primera)
H, V = set(), set()  # H: (fila_borde, col) ; V: (col_borde, fila)
for r in range(1, NR + 1):
    for c in range(1, NC + 1):
        b = ws.cell(r, c).border
        if b is None:
            continue
        if b.top is not None and b.top.style: H.add((r - 1, c))
        if b.bottom is not None and b.bottom.style: H.add((r, c))
        if b.left is not None and b.left.style: V.add((c - 1, r))
        if b.right is not None and b.right.style: V.add((c, r))
def interior_h(rb, c):
    return any(r1 <= rb < r2 and c1 <= c <= c2 for (r1, c1, r2, c2) in merged)
def interior_v(cb, r):
    return any(c1 <= cb < c2 and r1 <= r <= r2 for (r1, c1, r2, c2) in merged)
H = sorted(x for x in H if not interior_h(*x))
V = sorted(x for x in V if not interior_v(*x))
# Unir segmentos contiguos
def unir(pares):
    out, actual = [], None
    for (a, b) in pares:
        if actual and actual[0] == a and actual[2] == b - 1:
            actual[2] = b
        else:
            if actual: out.append(actual)
            actual = [a, b, b]
    if actual: out.append(actual)
    return out
lineas_h = unir(H)            # [fila_borde, col_desde, col_hasta]
lineas_v = unir(V)            # [col_borde, fila_desde, fila_hasta]

# Rótulos fijos
rotulos = []
for row in ws.iter_rows(min_row=1, max_row=NR, max_col=NC):
    for c in row:
        if c.coordinate in DINAMICAS or c.value is None or isinstance(c.value, bool):
            continue
        r1, c1, r2, c2 = rango(c.row, c.column)
        f = c.font
        rotulos.append({
            "r": [r1, c1, r2, c2],
            "t": str(c.value).replace("\n", " ").strip() if c.coordinate != "B100" else str(c.value).replace(" \n", " ").replace("\n", " ").strip(),
            "b": bool(f.b),
            "s": float(f.sz) if f.sz else 10.0,
            "col": color_fuente(c),
            "h": c.alignment.horizontal or ("right" if isinstance(c.value, (int, float)) else "left"),
            "v": c.alignment.vertical or "bottom",
            "w": bool(c.alignment.wrap_text) or c.coordinate == "B100",
        })

def alin(coord):
    c = ws[coord]
    r1, c1, r2, c2 = rango(c.row, c.column)
    return {"r": [r1, c1, r2, c2], "h": c.alignment.horizontal or "left", "v": c.alignment.vertical or "bottom"}
celdas = {k: alin(k) for k in ["A1","B1","B2","B3","D2","A5"]}
DATOS = ["C9","C11","G11","C13","C15","C17","G17","B21","G21","G23","G25","G27","E29","G29","D33","C35","G35","D37","G37","D39","G39","D42","F46","H46","F48","H48","F50","H52","G54","G59","B64","F64","B65","F65","B66","F66"] + [f"{c}{r}" for r in range(74, 89, 2) for c in "CG"]
CASILLAS = ["G42","H42","I42","E57","F57","G57","H57","I57","I92","I94","I96","I98"]
datos = {k: alin(k) for k in DATOS}
casillas = {k: alin(k) for k in CASILLAS}
anchos = json.load(open(sys.argv[3]))
img = ws._images[0].anchor
lado = round(img.ext.width / 12700, 2)
# x: inicio de la columna de anclaje + desplazamiento (EMU → pt), sin pasar del borde derecho de la
# planilla (Excel/LibreOffice/Sheets muestran el logo dentro de la columna I).
x_logo = min(sum(cols[: img._from.col]) + img._from.colOff / 12700, sum(cols) - lado)
logo = {"col": img._from.col, "fila": img._from.row, "lado": lado, "x": round(x_logo, 2)}
cab = {k: {"b": bool(ws[k].font.b), "s": float(ws[k].font.sz or 10), "col": color_fuente(ws[k])} for k in ["A1","B1","B2","B3","D2"]}

ts = f"""// GENERADO desde la hoja en blanco «16» de Cuarto.xlsx (ficha de matrícula del establecimiento)
// con scripts/ficha-matricula/generar_plantilla.py. Solo geometría, rellenos, bordes y rótulos: sin datos de
// estudiantes. No editar a mano: regenerar si cambia la planilla.
// Unidades: anchos y altos en puntos (Arial 10: 7 px por carácter + 5 px; 1 px = 0,75 pt).
// Filas y columnas numeradas desde 1, como en Excel. Bordes: [borde, desde, hasta].

export const COLUMNAS_PT: readonly number[] = {json.dumps(cols)};
export const FILAS_PT: readonly number[] = {json.dumps(filas)};
/** Página de la planilla: Carta vertical, márgenes 0,25" laterales y 0,75" arriba/abajo, centrada, ajustada a 1 página. */
export const PAGINA = {{ ancho: 612, alto: 792, margenX: 18, margenY: 54 }} as const;
export const VERDE = "#34A853";

export type Rango = readonly [number, number, number, number];
export interface Rotulo {{
  r: Rango;
  t: string;
  b: boolean;
  s: number;
  col: string | null;
  h: string;
  v: string;
  w: boolean;
}}
export const RELLENOS: readonly [number, number, number, number, string][] = {json.dumps(rellenos)};
export const LINEAS_H: readonly [number, number, number][] = {json.dumps(lineas_h)};
export const LINEAS_V: readonly [number, number, number][] = {json.dumps(lineas_v)};
export const ROTULOS: readonly Rotulo[] = {json.dumps(rotulos, ensure_ascii=False, indent=0)};
/** Celdas del encabezado que se llenan con los datos del colegio. */
export const CELDAS_ENCABEZADO = {json.dumps(celdas)} as const;
export const ESTILO_ENCABEZADO = {json.dumps(cab)} as const;
/** Logo: celda de anclaje (0 = primera), lado y posición horizontal «x» en puntos. */
export const LOGO = {json.dumps(logo)} as const;
/** Celdas que reciben datos de la matrícula (rango y alineación de la planilla). */
export const CELDAS_DATOS = {json.dumps(datos)} as const;
export type CeldaDato = keyof typeof CELDAS_DATOS;
/** Casillas de verificación de la planilla (TRUE/FALSE en Excel). */
export const CELDAS_CASILLAS = {json.dumps(casillas)} as const;
export type CeldaCasilla = keyof typeof CELDAS_CASILLAS;
/** Anchos de Helvetica (métrica de Arial) por 1000 unidades, caracteres 32 a 126. */
export const ANCHOS_HELVETICA = {json.dumps(anchos)} as const;
"""
open(salida, "w").write(ts)
print("cols", sum(cols), "filas", sum(filas), "rellenos", len(rellenos), "H", len(lineas_h), "V", len(lineas_v), "rotulos", len(rotulos))
