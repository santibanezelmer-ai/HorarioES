// Ajustes › Correos enviados: configuración del envío y resultado real por destinatario.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { actualizarEntregasCorreos, estadoCorreos } from "@/lib/correo.functions";

const TIPO: Record<string, string> = {
  invitacion: "Invitación",
  confirmacion_cuenta: "Confirmación de cuenta",
  reenvio_activacion: "Reenvío de activación",
  activacion_apoderado: "Activación apoderado",
  recuperacion_clave: "Recuperación de clave",
};

const ESTADO: Record<string, { texto: string; clase: string }> = {
  no_configurado: { texto: "No enviado (sin proveedor)", clase: "bg-destructive/15 text-destructive" },
  rechazado: { texto: "Rechazado", clase: "bg-destructive/15 text-destructive" },
  aceptado: { texto: "Aceptado por el proveedor", clase: "bg-primary/15 text-primary" },
  enviado: { texto: "Enviado", clase: "bg-primary/15 text-primary" },
  demorado: { texto: "Entrega demorada", clase: "bg-warning/20 text-warning" },
  entregado: { texto: "Entregado", clase: "bg-success/20 text-success" },
  rebotado: { texto: "Rebotado", clase: "bg-destructive/15 text-destructive" },
  queja: { texto: "Marcado como spam", clase: "bg-destructive/15 text-destructive" },
};

export function CorreosPanel({ colegioId, accessToken }: { colegioId: string; accessToken: string }) {
  const qc = useQueryClient();
  const [actualizando, setActualizando] = useState(false);
  const clave = ["correos-envios", colegioId];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: clave,
    queryFn: () => estadoCorreos({ data: { accessToken, colegioId } }),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const actualizar = async () => {
    setActualizando(true);
    try {
      const r = await actualizarEntregasCorreos({ data: { accessToken, colegioId } });
      if (r.error) toast.error(r.error, { duration: 10000 });
      else toast.success(`Revisados ${r.revisados} envíos pendientes · ${r.actualizados} actualizados`);
      await qc.invalidateQueries({ queryKey: clave });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo consultar el proveedor");
    } finally {
      setActualizando(false);
    }
  };

  const envios = data?.envios ?? [];
  const fallidos = envios.filter((e) => ["no_configurado", "rechazado", "rebotado", "queja"].includes(e.estado)).length;

  return (
    <section className="bg-surface border border-border rounded-2xl p-5 shadow-card">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <Mail className="w-4 h-4" /> Correos enviados
        </h2>
        <Button size="sm" variant="outline" onClick={actualizar} disabled={actualizando || !data?.resend} className="gap-1.5 text-xs h-8">
          {actualizando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Actualizar entregas
        </Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {error && (
        <div className="text-sm text-destructive space-y-2">
          <p>{error instanceof Error ? error.message : "No se pudo leer el registro de correos."}</p>
          <Button size="sm" variant="outline" onClick={() => refetch()}>Reintentar</Button>
        </div>
      )}

      {data && (
        <div className="space-y-3">
          {data.resend ? (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-success" /> Invitaciones por Resend desde <b>{data.remitente}</b>.
            </p>
          ) : (
            <p className="text-xs rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-destructive flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              El envío de invitaciones por correo no está configurado (falta RESEND_API_KEY). Las invitaciones se
              crean, pero hay que compartir el enlace manualmente.
            </p>
          )}
          {fallidos > 0 && (
            <p className="text-xs text-destructive">{fallidos} correo(s) no llegaron a salir o fueron rechazados: revisa el motivo de cada uno.</p>
          )}
          {envios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay envíos registrados.</p>
          ) : (
            <div className="border border-border rounded-lg divide-y divide-border max-h-96 overflow-y-auto">
              {envios.map((e) => {
                const est = ESTADO[e.estado] ?? { texto: e.estado, clase: "bg-surface-2" };
                return (
                  <div key={e.id} className="p-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{e.destinatario}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${est.clase}`}>{est.texto}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {TIPO[e.tipo] ?? e.tipo} · {e.proveedor === "supabase_auth" ? "Supabase Auth" : e.proveedor === "resend" ? "Resend" : "sin proveedor"} ·{" "}
                      {new Date(e.created_at).toLocaleString("es-CL")}
                    </div>
                    {e.error && <div className="text-xs text-destructive mt-0.5">{e.error}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
