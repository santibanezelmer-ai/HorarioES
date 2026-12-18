// Campana de notificaciones operativas reales (useNotificaciones).
// Al abrir una notificación o cerrar la campana después de verlas, se marcan como vistas y se borran.
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, AlertTriangle, Bell, CheckCheck, CheckCircle2, Info, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNotificaciones, type Notif } from "@/lib/use-notificaciones";
import { cn } from "@/lib/utils";

export function NotificationBell() {
  const { data: notifs = [], isLoading, marcarVista, marcarTodasVistas } = useNotificaciones();
  const [abierto, setAbierto] = useState(false);
  const vistasAlAbrirRef = useRef<Notif[]>([]);

  const total = notifs.length;
  const hayCriticas = notifs.some((n) => n.severity === "critical");

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      // Guardamos la instantánea de las notificaciones mostradas al abrir
      vistasAlAbrirRef.current = notifs;
      setAbierto(true);
    } else {
      // Al cerrar tras haberlas visto, se borran automáticamente
      if (vistasAlAbrirRef.current.length > 0) {
        marcarTodasVistas(vistasAlAbrirRef.current);
        vistasAlAbrirRef.current = [];
      }
      setAbierto(false);
    }
  };

  return (
    <Popover open={abierto} onOpenChange={handleOpenChange}>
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
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-foreground">Notificaciones institucionales</span>
            {total > 0 && (
              <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-primary">
                {total}
              </span>
            )}
          </div>
          {total > 0 && (
            <button
              type="button"
              onClick={() => {
                vistasAlAbrirRef.current = [];
                marcarTodasVistas(notifs);
              }}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-primary transition hover:bg-primary-soft"
              title="Marcar todas como vistas"
            >
              <CheckCheck className="h-3 w-3" /> Limpiar
            </button>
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
              const contenido = (
                <div className="flex flex-1 gap-2.5 min-w-0">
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
              return (
                <div
                  key={n.id}
                  className="group flex items-start gap-1 rounded-xl p-2.5 transition hover:bg-surface-2"
                >
                  {n.to ? (
                    <Link
                      to={n.to}
                      onClick={() => {
                        marcarVista(n);
                        setAbierto(false);
                      }}
                      className="flex flex-1 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {contenido}
                    </Link>
                  ) : (
                    <div className="flex flex-1 min-w-0" onClick={() => marcarVista(n)}>
                      {contenido}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label="Descartar notificación"
                    title="Marcar como vista"
                    onClick={(e) => {
                      e.stopPropagation();
                      marcarVista(n);
                    }}
                    className="shrink-0 rounded-md p-1 text-muted-foreground opacity-70 transition hover:bg-surface-3 hover:text-foreground hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
