// Tarjeta KPI: valor principal, descripción, interpretación y tendencia opcional.
// No inventa datos: con valor nulo muestra el estado vacío indicado.
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { TONO_ICONO, TONO_TEXTO, type Tono } from "./tonos";

export interface StatCardProps {
  icon: LucideIcon;
  /** Nombre del indicador (se muestra en mayúsculas pequeñas). */
  label: string;
  /** Valor real; null/undefined → estado vacío. */
  value: number | string | null | undefined;
  /** Texto bajo el valor que explica qué mide. */
  description?: string;
  /** Lectura del valor (p. ej. "Cumple la referencia del 85 %"). */
  interpretacion?: string;
  tono?: Tono;
  /** Solo si existen datos históricos reales. */
  tendencia?: { texto: string; direccion: "sube" | "baja" | "estable"; positiva?: boolean };
  /** Mensaje cuando no hay registros. */
  vacio?: string;
  to?: string;
  isLoading?: boolean;
}

export function StatCard({
  icon: Icon,
  label,
  value,
  description,
  interpretacion,
  tono = "primario",
  tendencia,
  vacio = "Sin registros aún",
  to,
  isLoading,
}: StatCardProps) {
  const sinDato = value === null || value === undefined || value === "";
  const contenido = (
    <div className="group relative h-full rounded-2xl border border-border bg-surface p-4 shadow-card transition-all sm:p-5 duration-200 hover:border-primary/30 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <span className="text-[10px] font-bold uppercase leading-tight tracking-wide text-muted-foreground sm:text-[11px]">
          {label}
        </span>
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-9 sm:w-9",
            TONO_ICONO[tono],
          )}
        >
          <Icon className="h-[18px] w-[18px]" />
        </span>
      </div>

      <div className="mt-1.5 min-h-[2rem] sm:mt-2 sm:min-h-[2.5rem]">
        {isLoading ? (
          <span
            className="inline-block h-8 w-20 animate-pulse rounded-lg bg-muted"
            aria-label="Cargando"
          />
        ) : sinDato ? (
          <span className="text-sm font-medium text-muted-foreground">{vacio}</span>
        ) : (
          <span className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            {value}
          </span>
        )}
      </div>

      {description && (
        <p className="mt-1 hidden text-xs text-muted-foreground sm:block">{description}</p>
      )}

      {!isLoading && !sinDato && (interpretacion || tendencia) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {interpretacion && (
            <p className={cn("text-xs font-semibold", TONO_TEXTO[tono])}>{interpretacion}</p>
          )}
          {tendencia && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 text-[11px] font-semibold",
                tendencia.positiva === undefined
                  ? "text-muted-foreground"
                  : tendencia.positiva
                    ? "text-success"
                    : "text-destructive",
              )}
            >
              {tendencia.direccion === "sube" ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : tendencia.direccion === "baja" ? (
                <ArrowDownRight className="h-3.5 w-3.5" />
              ) : (
                <Minus className="h-3.5 w-3.5" />
              )}
              {tendencia.texto}
            </span>
          )}
        </div>
      )}

      {to && (
        <ArrowRight className="absolute bottom-4 right-4 h-4 w-4 text-muted-foreground/40 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
      )}
    </div>
  );
  return to ? (
    <Link
      to={to}
      className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {contenido}
    </Link>
  ) : (
    contenido
  );
}
