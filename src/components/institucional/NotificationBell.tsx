// Campana de notificaciones operativas reales (useNotificaciones). Sin datos inventados.
import { Link } from "@tanstack/react-router";
import { AlertCircle, AlertTriangle, Bell, CheckCircle2, Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNotificaciones } from "@/lib/use-notificaciones";
import { cn } from "@/lib/utils";

export function NotificationBell() {
  const { data: notifs = [], isLoading } = useNotificaciones();
  const total = notifs.length;
  const hayCriticas = notifs.some((n) => n.severity === "critical");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={total ? `Notificaciones: ${total} pendientes` : "Notificaciones"}
          className="relative rounded-xl p-2 text-muted-foreground transition hover:bg-surface-3 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Bell className="h-5 w-5" />
          {total > 0 && (
            <span
              className={cn(
                "absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white ring-2 ring-surface",
                hayCriticas ? "bg-destructive" : "bg-warning",
              )}
            >
              {total}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-xs font-bold text-foreground">Notificaciones institucionales</span>
          {total > 0 && (
            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-primary">
              {total}
            </span>
          )}
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto p-2">
          {isLoading ? (
            <div className="space-y-2 p-2">
              <div className="h-10 animate-pulse rounded-lg bg-muted" />
              <div className="h-10 animate-pulse rounded-lg bg-muted" />
            </div>
          ) : total === 0 ? (
            <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> Todo al día, sin alertas
              operativas pendientes.
            </div>
          ) : (
            notifs.map((n) => {
              const Icon =
                n.severity === "critical"
                  ? AlertCircle
                  : n.severity === "warning"
                    ? AlertTriangle
                    : Info;
              const color =
                n.severity === "critical"
                  ? "text-destructive"
                  : n.severity === "warning"
                    ? "text-warning"
                    : "text-info";
              const cuerpo = (
                <div className="flex gap-2.5 rounded-xl p-2.5 transition hover:bg-surface-2">
                  <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", color)} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground">{n.title}</div>
                    {n.detail && (
                      <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                        {n.detail}
                      </div>
                    )}
                    {n.to && n.actionLabel && (
                      <div className="mt-1 text-[11px] font-semibold text-primary">
                        {n.actionLabel} →
                      </div>
                    )}
                  </div>
                </div>
              );
              return n.to ? (
                <Link
                  key={n.id}
                  to={n.to}
                  className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {cuerpo}
                </Link>
              ) : (
                <div key={n.id}>{cuerpo}</div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
