// Estado de carga uniforme: texto accesible (role="status") y filas esqueleto.
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function Cargando({
  texto = "Cargando…",
  filas = 3,
  className,
}: {
  texto?: string;
  filas?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("rounded-2xl border border-border bg-surface p-5 shadow-card", className)}
    >
      <span className="sr-only">{texto}</span>
      <div className="space-y-3" aria-hidden>
        <Skeleton className="h-4 w-1/3" />
        {Array.from({ length: filas }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-xl" />
        ))}
      </div>
      <p className="mt-4 text-xs font-medium text-muted-foreground" aria-hidden>
        {texto}
      </p>
    </div>
  );
}
