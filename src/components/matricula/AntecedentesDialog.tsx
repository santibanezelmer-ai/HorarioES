// Edición de los antecedentes complementarios que pide la ficha impresa y que el formulario de
// postulación no recoge (familia, salud, socioeconómicos, autorizados para retirar, autorizaciones).
// Se guardan en matriculas.ficha_complementaria. No cambian la verificación de la ficha.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  GRUPOS_COMPLEMENTARIOS,
  MAX_AUTORIZADOS,
  erroresAntecedentes,
  leerCampoComplementario as leerCampo,
  leerFichaComplementaria,
  type CampoComplementario,
  type FichaComplementaria,
} from "@/lib/matricula-ficha";
import { mensajeErrorMatricula } from "@/lib/matricula-revision";

const INPUT =
  "mt-1 w-full bg-surface-2 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary";

type Grupo = CampoComplementario["grupo"];

export function AntecedentesDialog({
  matriculaId,
  valor,
  oficializada,
  onClose,
}: {
  matriculaId: string;
  valor: unknown;
  oficializada: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<FichaComplementaria>(() => leerFichaComplementaria(valor));
  const [grupo, setGrupo] = useState<Grupo | "retiro">("estudiante");

  const set = (c: CampoComplementario, v: string) =>
    setF((prev) => ({ ...prev, [c.grupo]: { ...(prev[c.grupo] as object), [c.clave]: v } }));

  const guardar = useMutation({
    mutationFn: async () => {
      const errores = erroresAntecedentes(f);
      if (errores.length) throw new Error(errores.join(" · "));
      const { error } = await supabase
        .from("matriculas")
        .update({
          ficha_complementaria: f as unknown as never,
          updated_at: new Date().toISOString(),
        })
        .eq("id", matriculaId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Antecedentes guardados");
      qc.invalidateQueries({ queryKey: ["matricula-detail", matriculaId] });
      onClose();
    },
    onError: (e) =>
      toast.error(mensajeErrorMatricula(e, "No se pudieron guardar los antecedentes")),
  });

  const actual = GRUPOS_COMPLEMENTARIOS.find((g) => g.id === grupo);
  const pestañas: { id: typeof grupo; titulo: string }[] = [
    ...GRUPOS_COMPLEMENTARIOS.map((g) => ({ id: g.id as typeof grupo, titulo: g.titulo })),
    { id: "retiro", titulo: "Autorizados para retirar" },
  ];

  return (
    <Dialog open onOpenChange={(a) => !a && onClose()}>
      <DialogContent
        ocultarCerrar
        aria-describedby={undefined}
        className="bg-surface border border-border rounded-2xl max-w-3xl w-[96vw] max-h-[90vh] p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <DialogTitle asChild>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-primary" /> Antecedentes complementarios de la
              ficha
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
        {oficializada && (
          <p className="text-xs text-muted-foreground">
            La matrícula está oficializada: sus datos oficiales no cambian. Estos antecedentes solo
            completan la ficha impresa.
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {pestañas.map((p) => (
            <button
              key={p.id}
              onClick={() => setGrupo(p.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                grupo === p.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-surface-2 text-foreground border-border hover:bg-surface-3"
              }`}
            >
              {p.titulo}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0 overflow-auto pr-1">
          {actual && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {actual.campos.map((c) => {
                const v = leerCampo(f, c);
                return (
                  <label key={c.clave} className="text-xs font-semibold text-foreground">
                    {c.etiqueta}
                    {c.tipo === "casilla" ? (
                      <span className="mt-1 flex items-center gap-2 font-normal">
                        <input
                          type="checkbox"
                          className="w-4 h-4"
                          checked={v === "si"}
                          onChange={(e) => set(c, e.target.checked ? "si" : "")}
                        />
                        Marcar
                      </span>
                    ) : c.tipo === "credencial" ? (
                      <select className={INPUT} value={v} onChange={(e) => set(c, e.target.value)}>
                        <option value="">Sin indicar</option>
                        <option value="si">Sí</option>
                        <option value="no">No</option>
                        <option value="en_tramite">En trámite</option>
                      </select>
                    ) : c.tipo === "sino" ? (
                      <select className={INPUT} value={v} onChange={(e) => set(c, e.target.value)}>
                        <option value="">Sin indicar</option>
                        <option value="si">Sí</option>
                        <option value="no">No</option>
                      </select>
                    ) : c.tipo === "opciones" ? (
                      <select className={INPUT} value={v} onChange={(e) => set(c, e.target.value)}>
                        {(c.opciones ?? []).map((o) => (
                          <option key={o} value={o}>
                            {o || "Sin indicar"}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className={INPUT}
                        value={v}
                        maxLength={200}
                        type={
                          c.tipo === "fecha"
                            ? "date"
                            : c.tipo === "email"
                              ? "email"
                              : c.tipo === "anio"
                                ? "number"
                                : "text"
                        }
                        min={c.tipo === "anio" ? 1990 : undefined}
                        max={c.tipo === "anio" ? 2100 : undefined}
                        onChange={(e) => set(c, e.target.value)}
                      />
                    )}
                  </label>
                );
              })}
            </div>
          )}
          {grupo === "retiro" && (
            <div className="space-y-3">
              {f.autorizados_retiro.map((a, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[2fr_1fr_auto] gap-2 items-end"
                >
                  {(["nombre", "telefono"] as const).map((k) => (
                    <label key={k} className="text-xs font-semibold text-foreground">
                      {{ nombre: "Nombre completo", telefono: "Número de teléfono" }[k]}
                      <input
                        className={INPUT}
                        value={a[k]}
                        maxLength={120}
                        onChange={(e) =>
                          setF((p) => ({
                            ...p,
                            autorizados_retiro: p.autorizados_retiro.map((x, j) =>
                              j === i ? { ...x, [k]: e.target.value } : x,
                            ),
                          }))
                        }
                      />
                    </label>
                  ))}
                  <button
                    aria-label="Quitar"
                    className="p-2 text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      setF((p) => ({
                        ...p,
                        autorizados_retiro: p.autorizados_retiro.filter((_, j) => j !== i),
                      }))
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {f.autorizados_retiro.length < MAX_AUTORIZADOS && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setF((p) => ({
                      ...p,
                      autorizados_retiro: [
                        ...p.autorizados_retiro,
                        { nombre: "", telefono: "" },
                      ],
                    }))
                  }
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar persona
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending ? "Guardando…" : "Guardar antecedentes"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
