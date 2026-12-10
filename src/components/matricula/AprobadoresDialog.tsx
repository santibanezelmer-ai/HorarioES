// Autorizaciones para oficializar matrículas. Solo Dirección o Administración (permiso «delegar")
// ven este diálogo; las funciones de la base de datos vuelven a comprobarlo en cada acción.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { mensajeErrorMatricula } from "@/lib/matricula-revision";

interface FilaAprobador {
  user_id: string;
  nombre: string | null;
  email: string | null;
  roles: string[] | null;
  por_rol: boolean;
  autorizado: boolean;
  otorgado_en: string | null;
}

export function AprobadoresDialog({
  colegioId,
  onClose,
}: {
  colegioId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const lista = useQuery({
    queryKey: ["aprobadores-matricula", colegioId],
    queryFn: async (): Promise<FilaAprobador[]> => {
      const { data, error } = await supabase.rpc("listar_aprobadores_matricula", {
        p_colegio_id: colegioId,
      });
      if (error) throw error;
      return (data ?? []) as FilaAprobador[];
    },
  });

  const cambiar = useMutation({
    mutationFn: async ({ userId, otorgar }: { userId: string; otorgar: boolean }) => {
      const { error } = otorgar
        ? await supabase.rpc("otorgar_aprobador_matricula", {
            p_colegio_id: colegioId,
            p_user_id: userId,
            p_motivo: motivo.trim() || undefined,
          })
        : await supabase.rpc("revocar_aprobador_matricula", {
            p_colegio_id: colegioId,
            p_user_id: userId,
          });
      if (error) throw error;
    },
    onSuccess: (_, v) => {
      toast.success(v.otorgar ? "Autorización otorgada" : "Autorización revocada");
      qc.invalidateQueries({ queryKey: ["aprobadores-matricula", colegioId] });
      qc.invalidateQueries({ queryKey: ["permisos-matricula"] });
    },
    onError: (e) => toast.error(mensajeErrorMatricula(e, "No se pudo cambiar la autorización")),
  });

  const filas = lista.data ?? [];
  return (
    <Dialog open onOpenChange={(a) => !a && onClose()}>
      <DialogContent
        ocultarCerrar
        aria-describedby={undefined}
        className="bg-surface border border-border rounded-2xl max-w-2xl w-[96vw] max-h-[88vh] p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <DialogTitle asChild>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" /> Autorizaciones para oficializar
              matrículas
            </h3>
          </DialogTitle>
          <button
            aria-label="Cerrar"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          Administración y Dirección oficializan por su rol. Aquí puedes autorizar expresamente a
          otra persona del establecimiento (por ejemplo, secretaría o UTP). Cada autorización y
          revocación queda registrada.
        </p>
        <label className="text-xs font-semibold text-foreground">
          Motivo de la autorización (opcional)
          <input
            value={motivo}
            maxLength={300}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej: Encargada de matrícula 2027"
            className="mt-1 w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-xs font-normal"
          />
        </label>
        <div className="flex-1 min-h-0 overflow-auto rounded-xl border border-border">
          {lista.isLoading ? (
            <p className="p-4 text-xs text-muted-foreground">Cargando…</p>
          ) : lista.error ? (
            <p className="p-4 text-xs text-destructive">
              {mensajeErrorMatricula(lista.error, "No se pudo cargar el listado")}
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2">Persona</th>
                  <th className="text-left px-3 py-2">Roles</th>
                  <th className="text-left px-3 py-2">Oficializa</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.user_id} className="border-t border-border">
                    <td className="px-3 py-2">
                      <div className="font-medium text-foreground">{f.nombre || "Sin nombre"}</div>
                      {f.email && <div className="text-muted-foreground">{f.email}</div>}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {(f.roles ?? []).join(", ")}
                    </td>
                    <td className="px-3 py-2">
                      {f.por_rol ? (
                        <span className="text-success font-semibold">Por su rol</span>
                      ) : f.autorizado ? (
                        <span className="text-primary font-semibold">
                          Autorizado
                          {f.otorgado_en &&
                            ` (${new Date(f.otorgado_en).toLocaleDateString("es-CL")})`}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">No</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!f.por_rol &&
                        (f.autorizado ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={cambiar.isPending}
                            onClick={() => cambiar.mutate({ userId: f.user_id, otorgar: false })}
                          >
                            <UserX className="w-3.5 h-3.5" /> Revocar
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={cambiar.isPending}
                            onClick={() => cambiar.mutate({ userId: f.user_id, otorgar: true })}
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Autorizar
                          </Button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
