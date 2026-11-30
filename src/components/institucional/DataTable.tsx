// Tabla de datos responsive: tabla desde lg (1024 px) y tarjetas apiladas en teléfonos y tabletas.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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
  if (filas.length === 0 && vacio) return <>{vacio}</>;
  const principal = columnas.find((c) => c.movil === "principal") ?? columnas[0];
  const detalle = columnas.filter((c) => c !== principal && c.movil !== "oculto");
  return (
    <div className="rounded-2xl border border-border bg-surface shadow-card">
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
            {filas.map((f) => (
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
      <ul className="divide-y divide-border lg:hidden">
        {filas.map((f) => (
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
    </div>
  );
}
