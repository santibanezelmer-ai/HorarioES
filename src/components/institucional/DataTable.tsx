// Tabla de datos responsive: tabla desde lg (1024 px) y tarjetas apiladas en teléfonos y tabletas.
// Rendimiento: en el navegador se dibuja solo la variante que corresponde al ancho (antes se
// dibujaban ambas y una quedaba oculta por CSS) y las filas se muestran por tramos de 100.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const TRAMO = 100;
const CONSULTA_ESCRITORIO = "(min-width: 1024px)";

/** true/false en el navegador; null en el servidor (se dibujan ambas variantes, como antes). */
function useEsEscritorio(): boolean | null {
  return useSyncExternalStore(
    (avisar) => {
      const mq = window.matchMedia(CONSULTA_ESCRITORIO);
      mq.addEventListener("change", avisar);
      return () => mq.removeEventListener("change", avisar);
    },
    () => window.matchMedia(CONSULTA_ESCRITORIO).matches,
    () => null,
  );
}

export interface ColumnaTabla<T> {
  id: string;
  encabezado: string;
  celda: (fila: T) => ReactNode;
  className?: string;
  /** principal: título de la tarjeta móvil; oculto: no se muestra en móvil. */
  movil?: "principal" | "detalle" | "oculto";
}

interface Props<T> {
  columnas: ColumnaTabla<T>[];
  filas: T[];
  claveFila: (fila: T) => string;
  vacio?: ReactNode;
  onFilaClick?: (fila: T) => void;
}

export function DataTable<T>({ columnas, filas, claveFila, vacio, onFilaClick }: Props<T>) {
  const esEscritorio = useEsEscritorio();
  const [limite, setLimite] = useState(TRAMO);
  // Nuevo conjunto de filas (p. ej. otro filtro): volver al primer tramo
  useEffect(() => setLimite(TRAMO), [filas]);
  if (filas.length === 0 && vacio) return <>{vacio}</>;
  const principal = columnas.find((c) => c.movil === "principal") ?? columnas[0];
  const detalle = columnas.filter((c) => c !== principal && c.movil !== "oculto");
  const visibles = filas.length > limite ? filas.slice(0, limite) : filas;
  const restantes = filas.length - visibles.length;
  return (
    <div className="rounded-2xl border border-border bg-surface shadow-card">
      {esEscritorio !== false && (
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2">
                {columnas.map((c) => (
                  <th
                    key={c.id}
                    className={cn(
                      "px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground",
                      c.className,
                    )}
                  >
                    {c.encabezado}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((f) => (
                <tr
                  key={claveFila(f)}
                  onClick={onFilaClick ? () => onFilaClick(f) : undefined}
                  className={cn(
                    "border-b border-border/70 last:border-0",
                    onFilaClick && "cursor-pointer hover:bg-surface-2",
                  )}
                >
                  {columnas.map((c) => (
                    <td key={c.id} className={cn("px-4 py-3 align-middle", c.className)}>
                      {c.celda(f)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {esEscritorio !== true && (
        <ul className="divide-y divide-border lg:hidden">
          {visibles.map((f) => (
            <li
              key={claveFila(f)}
              onClick={onFilaClick ? () => onFilaClick(f) : undefined}
              className={cn("space-y-1.5 p-4", onFilaClick && "cursor-pointer active:bg-surface-2")}
            >
              <div className="text-sm font-semibold text-foreground">{principal.celda(f)}</div>
              {detalle.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">{c.encabezado}</span>
                  <span className="text-right text-foreground">{c.celda(f)}</span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {restantes > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <span>
            Mostrando {visibles.length} de {filas.length}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLimite((l) => l + TRAMO)}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 font-semibold text-primary transition hover:bg-surface-2"
            >
              Mostrar {Math.min(TRAMO, restantes)} más (quedan {restantes})
            </button>
            <button
              type="button"
              onClick={() => setLimite(filas.length)}
              className="rounded-lg px-3 py-1.5 font-semibold text-muted-foreground transition hover:bg-surface-2 hover:text-foreground"
            >
              Mostrar todos
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
