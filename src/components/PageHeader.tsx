// Cabecera de página institucional. Mantiene la API anterior (title, subtitle, actions) y
// agrega opcionales: icon y eyebrow (antetítulo). Sin icon, usa el del módulo actual.
import type { ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { ubicacionActual } from "@/lib/navegacion";
import type { LucideIcon } from "lucide-react";

interface Props {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  icon?: LucideIcon;
  eyebrow?: string;
}

export function PageHeader({ title, subtitle, actions, icon, eyebrow }: Props) {
  // Sin icono explícito: el del módulo según la navegación (misma identidad en todas las páginas)
  const { pathname } = useLocation();
  const Icon = icon ?? ubicacionActual(pathname)?.icon;
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary sm:flex">
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && (
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              {eyebrow}
            </div>
          )}
          <h1 className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl text-balance">
            {title}
          </h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
