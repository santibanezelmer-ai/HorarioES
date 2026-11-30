// Tarjeta de módulo para portadas y grillas de acceso.
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";

interface Props {
  icon: LucideIcon;
  title: string;
  description?: string;
  to: string;
  insignia?: string;
}

export function ModuleCard({ icon: Icon, title, description, to, insignia }: Props) {
  return (
    <Link
      to={to}
      className="group flex h-full flex-col rounded-2xl border border-border bg-surface p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Icon className="h-5 w-5" />
        </span>
        {insignia && (
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
            {insignia}
          </span>
        )}
      </div>
      <h3 className="mt-4 text-sm font-bold text-foreground">{title}</h3>
      {description && <p className="mt-1 flex-1 text-xs text-muted-foreground">{description}</p>}
      <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary">
        Abrir <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
