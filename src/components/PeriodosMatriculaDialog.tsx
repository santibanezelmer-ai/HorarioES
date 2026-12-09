import { useState, useEffect, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Plus,
  Pencil,
  Trash2,
  Power,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import {
  savePeriodoMatricula,
  togglePeriodoMatricula,
  deletePeriodoMatricula,
} from "@/lib/periodos-matricula.functions";
import type { PeriodoMatriculaRow } from "@/lib/periodos-matricula.server";
import {
  evaluarEstadoPeriodo,
  extraerFechaISO,
  fechaHoyChileISO,
  formatearFechaCL,
  type EstadoVigenciaPeriodo,
} from "@/lib/periodos-matricula.shared";

export { evaluarEstadoPeriodo, extraerFechaISO, fechaHoyChileISO, formatearFechaCL };
export type { EstadoVigenciaPeriodo };

interface Props {
  open: boolean;
  onClose: () => void;
  accessToken: string;
  periodos: PeriodoMatriculaRow[];
  hoyChile?: string;
}

export function PeriodosMatriculaDialog({ open, onClose, accessToken, periodos, hoyChile }: Props) {
  const queryClient = useQueryClient();
  const hoyRef = hoyChile || fechaHoyChileISO();
  const nextYear = Number(hoyRef.slice(0, 4)) + 1;

  const emptyForm = () => ({
    id: undefined as string | undefined,
    nombre: `Proceso de Matrícula ${nextYear}`,
    anio: nextYear,
    fecha_inicio: hoyRef,
    fecha_fin: "",
    activo: true,
    instrucciones: "",
    requiere_documentos: false,
  });

  const [mode, setMode] = useState<"list" | "form">("list");
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (open) {
      setMode(periodos.length === 0 ? "form" : "list");
      setForm(emptyForm());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["periodos-matricula-admin"] });
    queryClient.invalidateQueries({ queryKey: ["periodo-activo"] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      return await savePeriodoMatricula({
        data: {
          accessToken,
          periodo: {
            id: form.id,
            nombre: form.nombre.trim(),
            anio: Number(form.anio),
            fecha_inicio: form.fecha_inicio,
            fecha_fin: form.fecha_fin.trim() ? form.fecha_fin.trim() : null,
            activo: form.activo,
            instrucciones: form.instrucciones.trim() ? form.instrucciones.trim() : null,
            requiere_documentos: form.requiere_documentos,
          },
        },
      });
    },
    onSuccess: () => {
      toast.success(form.id ? "Período de matrícula actualizado" : "Período de matrícula creado");
      invalidateAll();
      setMode("list");
      setForm(emptyForm());
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el período");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ periodoId, activo }: { periodoId: string; activo: boolean }) => {
      return await togglePeriodoMatricula({
        data: { accessToken, periodoId, activo },
      });
    },
    onSuccess: (_, vars) => {
      toast.success(
        vars.activo
          ? "Período de matrículas habilitado"
          : "Período de matrículas cerrado"
      );
      invalidateAll();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar el estado");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (periodoId: string) => {
      return await deletePeriodoMatricula({
        data: { accessToken, periodoId },
      });
    },
    onSuccess: () => {
      toast.success("Período eliminado");
      invalidateAll();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el período");
    },
  });

  if (!open) return null;

  const startEdit = (p: PeriodoMatriculaRow) => {
    setForm({
      id: p.id,
      nombre: p.nombre,
      anio: p.anio,
      fecha_inicio: extraerFechaISO(p.fecha_inicio) ?? hoyRef,
      fecha_fin: extraerFechaISO(p.fecha_fin) ?? "",
      activo: p.activo,
      instrucciones: p.instrucciones ?? "",
      requiere_documentos: p.requiere_documentos,
    });
    setMode("form");
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.nombre.trim()) {
      toast.error("Ingresa un nombre para el período");
      return;
    }
    if (form.fecha_fin && form.fecha_fin < form.fecha_inicio) {
      toast.error("La fecha de término no puede ser anterior a la fecha de inicio");
      return;
    }
    saveMutation.mutate();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-surface-2/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                Períodos de Matrícula
              </h2>
              <p className="text-xs text-muted-foreground">
                Abre, programa fechas o cierra el proceso de matrículas del establecimiento.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface-2 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {mode === "list" ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Períodos configurados ({periodos.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setForm(emptyForm());
                    setMode("form");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold hover:bg-primary/90 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo Período
                </button>
              </div>

              {periodos.length === 0 ? (
                <div className="border border-dashed border-border rounded-xl p-8 text-center space-y-2">
                  <Calendar className="w-8 h-8 text-muted-foreground mx-auto opacity-50" />
                  <p className="text-sm font-semibold text-foreground">
                    Aún no hay períodos de matrícula creados
                  </p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                    Crea un período con fecha de inicio y término para habilitar el portal público y las matrículas presenciales.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {periodos.map((p) => {
                    const vigencia = evaluarEstadoPeriodo(p, hoyRef);
                    const badge = {
                      abierto: {
                        label: "Abierto ahora",
                        cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
                        icon: CheckCircle2,
                      },
                      programado: {
                        label: "Programado",
                        cls: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
                        icon: Clock,
                      },
                      vencido: {
                        label: "Plazo vencido",
                        cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
                        icon: AlertTriangle,
                      },
                      cerrado: {
                        label: "Cerrado",
                        cls: "bg-muted text-muted-foreground border-border",
                        icon: Power,
                      },
                    }[vigencia];
                    const BadgeIcon = badge.icon;

                    return (
                      <div
                        key={p.id}
                        className={`rounded-xl border p-4 transition-all ${
                          p.activo
                            ? "border-primary/40 bg-primary/5"
                            : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-foreground">
                                {p.nombre}
                              </span>
                              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-surface-2 text-muted-foreground">
                                Año {p.anio}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}
                              >
                                <BadgeIcon className="w-3 h-3" />
                                {badge.label}
                              </span>
                            </div>

                            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                              <span>
                                <strong>Inicio:</strong> {formatearFechaCL(p.fecha_inicio)}
                              </span>
                              <span>
                                <strong>Término:</strong> {formatearFechaCL(p.fecha_fin)}
                              </span>
                              {p.requiere_documentos && (
                                <span className="text-primary font-medium">
                                  · Documentos obligatorios
                                </span>
                              )}
                            </div>

                            {p.instrucciones && (
                              <p className="text-[11px] text-muted-foreground line-clamp-2 pt-0.5">
                                {p.instrucciones}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={toggleMutation.isPending}
                              onClick={() =>
                                toggleMutation.mutate({ periodoId: p.id, activo: !p.activo })
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                p.activo
                                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20"
                                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20"
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              {p.activo ? "Cerrar" : "Habilitar"}
                            </button>

                            <button
                              type="button"
                              onClick={() => startEdit(p)}
                              className="p-1.5 rounded-lg border border-border bg-surface hover:bg-surface-2 text-muted-foreground hover:text-foreground transition-colors"
                              title="Editar período"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `¿Eliminar el período "${p.nombre}"? Solo se eliminará si no tiene matrículas asociadas.`
                                  )
                                ) {
                                  deleteMutation.mutate(p.id);
                                }
                              }}
                              className="p-1.5 rounded-lg border border-border bg-surface hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                              title="Eliminar período"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">
                  {form.id ? "Editar Período de Matrícula" : "Nuevo Período de Matrícula"}
                </h3>
                {periodos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMode("list")}
                    className="text-xs text-muted-foreground hover:text-foreground underline"
                  >
                    Volver a la lista
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Nombre del período *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.nombre}
                    onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                    placeholder="Ej. Proceso de Matrícula 2027"
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Año escolar *
                  </label>
                  <input
                    type="number"
                    required
                    min={2020}
                    max={2040}
                    value={form.anio}
                    onChange={(e) => setForm({ ...form, anio: Number(e.target.value) })}
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Fecha de apertura *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.fecha_inicio}
                    onChange={(e) => setForm({ ...form, fecha_inicio: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Día desde el cual el portal público acepta postulaciones.
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Fecha de cierre (opcional)
                  </label>
                  <input
                    type="date"
                    value={form.fecha_fin}
                    min={form.fecha_inicio || undefined}
                    onChange={(e) => setForm({ ...form, fecha_fin: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Déjala vacía si prefieres cerrar el proceso manualmente.
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground block">
                  Instrucciones para familias (opcional)
                </label>
                <textarea
                  rows={3}
                  value={form.instrucciones}
                  onChange={(e) => setForm({ ...form, instrucciones: e.target.value })}
                  placeholder="Ej. Ten a mano el certificado de nacimiento del estudiante y la cédula del apoderado titular."
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.activo}
                    onChange={(e) => setForm({ ...form, activo: e.target.checked })}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      Habilitar este período ahora
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Si otro período estaba activo en el colegio, se desactivará automáticamente.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.requiere_documentos}
                    onChange={(e) =>
                      setForm({ ...form, requiere_documentos: e.target.checked })
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      Solicitar documentos adjuntos
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Indica a las familias que deben adjuntar la documentación de respaldo.
                    </div>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => (periodos.length > 0 ? setMode("list") : onClose())}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-surface-2 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  {saveMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {form.id ? "Guardar Cambios" : "Crear Período"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
