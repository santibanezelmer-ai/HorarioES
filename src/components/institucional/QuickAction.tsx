// Acceso rápido a una acción o módulo. Variante "hero" para la cabecera del dashboard.
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { TONO_ICONO, type Tono } from "./tonos";

interface Props {
  icon: LucideIcon;
  label: string;
  description?: string;
  to: string;
  tono?: Tono;
  variante?: "tarjeta" | "hero" | "hero-principal";
}

export function QuickAction({
  icon: Icon,
  label,
  description,
  to,
  tono = "primario",
  variante = "tarjeta",
}: Props) {
  if (variante !== "tarjeta") {
    return (
      <Link
        to={to}
        className={cn(
          "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
          variante === "hero-principal"
            ? "bg-white text-primary shadow hover:bg-white/90"
            : "border border-white/15 bg-white/10 text-white hover:bg-white/20",
        )}
      >
        <Icon className="h-4 w-4" />
        {label}
      </Link>
    );
  }
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-card transition-all hover:border-primary/30 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          TONO_ICONO[tono],
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-foreground">{label}</span>
        {description && (
          <span className="block truncate text-xs text-muted-foreground">{description}</span>
        )}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  );
}
