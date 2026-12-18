import { Link } from "@tanstack/react-router";
import { Bell, AlertTriangle, AlertCircle, Info, CheckCircle2, X } from "lucide-react";
import { useNotificaciones } from "@/lib/use-notificaciones";

export function NotificacionesPanel() {
  const { data: notifs = [], isLoading, marcarVista } = useNotificaciones();

  if (isLoading) return null;

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 shadow-card">
      <div className="flex items-center gap-2 mb-3">
        <Bell className="w-4 h-4 text-primary" />
        <h3 className="font-semibold text-sm">Notificaciones</h3>
        {notifs.length > 0 && (
          <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
            {notifs.length}
          </span>
        )}
      </div>
      {notifs.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" /> Todo al día, sin alertas operativas pendientes.
        </div>
      ) : (
        <div className="space-y-2">
          {notifs.map((n) => {
            const Icon = n.severity === "critical" ? AlertCircle : n.severity === "warning" ? AlertTriangle : Info;
            const containerStyles =
              n.severity === "critical"
                ? "bg-destructive/5 border-destructive/30 text-destructive"
                : n.severity === "warning"
                ? "bg-warning/5 border-warning/30 text-warning"
                : "bg-info/5 border-info/30 text-info";

            const btnPrimaryStyles =
              n.severity === "critical"
                ? "bg-destructive hover:bg-destructive text-destructive-foreground"
                : n.severity === "warning"
                ? "bg-warning hover:bg-warning text-warning-foreground"
                : "bg-primary hover:bg-primary/90 text-primary-foreground";

            return (
              <div
                key={n.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border ${containerStyles} transition-colors`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-xs text-foreground leading-tight">
                      {n.title}
                    </div>
                    {n.detail && (
                      <div className="text-muted-foreground text-[11px] mt-0.5 leading-snug">
                        {n.detail}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                  {n.secondaryTo && n.secondaryActionLabel && (
                    <Link
                      to={n.secondaryTo}
                      onClick={() => marcarVista(n)}
                      className="inline-flex items-center justify-center px-2.5 py-1 text-[11px] font-medium rounded-lg border border-border bg-surface hover:bg-muted text-foreground transition-colors"
                    >
                      {n.secondaryActionLabel}
                    </Link>
                  )}
                  {n.to && (
                    <Link
                      to={n.to}
                      onClick={() => marcarVista(n)}
                      className={`inline-flex items-center justify-center px-2.5 py-1 text-[11px] font-medium rounded-lg shadow-xs transition-colors ${btnPrimaryStyles}`}
                    >
                      {n.actionLabel || "Ver detalle"}
                    </Link>
                  )}
                  <button
                    type="button"
                    aria-label="Marcar como vista"
                    title="Marcar como vista"
                    onClick={() => marcarVista(n)}
                    className="p-1 rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
