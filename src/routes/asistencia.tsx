import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList, Check, X, Clock, FileText, Plus, Trash2, LogOut, AlertCircle, Calendar } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useMyDocente } from "@/lib/use-my-docente";
import { useCursosVisibles } from "@/lib/use-cursos-visibles";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { handleDbError } from "@/lib/db-errors";

import { Cargando, useConfirmacion } from "@/components/institucional";
export const Route = createFileRoute("/asistencia")({
  head: () => ({ meta: [{ title: "Asistencia — HorarioES" }] }),
  component: AsistenciaPage,
});

type Estado = "presente" | "ausente" | "atrasado" | "justificado";
const ETIQUETA_ESTADO: Record<Estado, string> = {
  presente: "Presente",
  ausente: "Ausente",
  atrasado: "Atrasado",
  justificado: "Justificado",
};
const ESTADOS: { v: Estado; label: string; icon: typeof Check; cls: string }[] = [
  { v: "presente", label: "P", icon: Check, cls: "bg-success/15 text-success hover:bg-success/25" },
  { v: "ausente", label: "A", icon: X, cls: "bg-destructive/15 text-destructive hover:bg-destructive/25" },
  { v: "atrasado", label: "T", icon: Clock, cls: "bg-warning/15 text-warning hover:bg-warning/25" },
  { v: "justificado", label: "J", icon: FileText, cls: "bg-info/15 text-info hover:bg-info/25" },
];

interface Alumno {
  id: string;
  nombres: string;
  apellidos: string;
  numero_lista: number | null;
  fecha_ingreso: string | null;
}
interface Asistencia { id: string; alumno_id: string; estado: Estado; observacion: string | null }


function AsistenciaPage() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const qc = useQueryClient();
  const cursos = useCursosVisibles();
  const [cursoId, setCursoId] = useState<string>("");
  const [fecha, setFecha] = useState<string>(() => new Date().toISOString().slice(0, 10));

  // Auto-seleccionar primer curso cuando esté disponible
  useEffect(() => {
    if (!cursoId && (cursos.data?.length ?? 0) > 0) {
      setCursoId(cursos.data![0].id);
    }
  }, [cursoId, cursos.data]);

  const { data: fechaReciente } = useQuery({
    queryKey: ["asistencia-fecha-reciente", cursoId],
    enabled: !!cursoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("asistencias")
        .select("fecha")
        .eq("curso_id", cursoId)
        .order("fecha", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return (data as { fecha: string } | null)?.fecha ?? null;
    },
  });

  const alumnosQ = useQuery({
    queryKey: ["alumnos", cursoId, fecha],
    enabled: !!cursoId && !!fecha,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alumnos")
        .select("id, nombres, apellidos, numero_lista, fecha_ingreso")
        .eq("curso_id", cursoId)
        .is("retirado_en", null)
        .or(`fecha_ingreso.is.null,fecha_ingreso.lte.${fecha}`)
        .order("numero_lista", { nullsFirst: false })
        .order("apellidos");
      if (error) throw error;
      return (data ?? []) as Alumno[];
    },
  });


  const asistQ = useQuery({
    queryKey: ["asistencias", cursoId, fecha],
    enabled: !!cursoId && !!fecha,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("asistencias")
        .select("id, alumno_id, estado, observacion")
        .eq("curso_id", cursoId)
        .eq("fecha", fecha);
      if (error) throw error;
      return (data ?? []) as Asistencia[];
    },
  });

  const mapByAlumno = useMemo(
    () => Object.fromEntries((asistQ.data ?? []).map((a) => [a.alumno_id, a])),
    [asistQ.data],
  );

  const setEstado = useMutation({
    mutationFn: async ({ alumnoId, estado, observacion }: { alumnoId: string; estado: Estado; observacion?: string }) => {
      if (!colegioId) throw new Error("Sin colegio");
      const existing = mapByAlumno[alumnoId];
      if (existing) {
        const { error } = await supabase
          .from("asistencias")
          .update({ estado, observacion: observacion ?? existing.observacion })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("asistencias").insert({
          colegio_id: colegioId, curso_id: cursoId, alumno_id: alumnoId, fecha, estado, observacion: observacion ?? null,
        } as never);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["asistencias", cursoId, fecha] }),
    onError: (e) => toast.error(handleDbError(e)),
  });

  const marcarTodosPresente = useMutation({
    mutationFn: async () => {
      if (!colegioId || !alumnosQ.data) return;
      const sinRegistro = alumnosQ.data.filter((al) => !mapByAlumno[al.id]);
      if (!sinRegistro.length) return;
      const rows = sinRegistro.map((al) => ({
        colegio_id: colegioId, curso_id: cursoId, alumno_id: al.id, fecha, estado: "presente" as Estado,
      }));
      const { error } = await supabase.from("asistencias").insert(rows as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["asistencias", cursoId, fecha] });
      toast.success("Marcados como presentes");
    },
    onError: (e) => toast.error(handleDbError(e)),
  });

  const counts = useMemo(() => {
    const c = { presente: 0, ausente: 0, atrasado: 0, justificado: 0, sin: 0 };
    (alumnosQ.data ?? []).forEach((al) => {
      const r = mapByAlumno[al.id];
      if (r) c[r.estado] += 1; else c.sin += 1;
    });
    return c;
  }, [alumnosQ.data, mapByAlumno]);

  return (
    <div>
      <PageHeader title="Asistencia" subtitle="Registro diario por curso" />

      <div className="bg-surface border border-border rounded-2xl p-4 mb-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end shadow-card">
        <div className="space-y-1.5">
          <Label>Curso</Label>
          <Select value={cursoId} onValueChange={setCursoId}>
            <SelectTrigger><SelectValue placeholder="Selecciona un curso" /></SelectTrigger>
            <SelectContent>
              {(cursos.data ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Fecha</Label>
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </div>
        <Button
          variant="secondary"
          disabled={!cursoId || marcarTodosPresente.isPending || !alumnosQ.data?.length}
          onClick={() => marcarTodosPresente.mutate()}
        >
          Marcar todos presentes
        </Button>
      </div>

      {!cursoId ? (
        <EmptyState icon={ClipboardList} title="Elige un curso" description="Selecciona un curso para registrar asistencia." />
      ) : alumnosQ.isLoading ? (
        <Cargando texto="Cargando alumnos…" />
      ) : (alumnosQ.data ?? []).length === 0 ? (
        <EmptyState icon={ClipboardList} title="Sin alumnos en este curso" description="Importa o agrega alumnos al curso desde Importar datos." />
      ) : (
        <>
          {counts.sin > 0 && fechaReciente && fecha !== fechaReciente && (
            <div className="mb-3 p-3 rounded-xl bg-info/10 border border-info/20 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-info">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-info" />
                <span>
                  No hay marcas registradas para el {fecha}. La fecha con registros más reciente es el <strong>{fechaReciente}</strong>.
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs border-info/30 hover:bg-info/20 text-info"
                onClick={() => setFecha(fechaReciente)}
              >
                Ver registros del {fechaReciente}
              </Button>
            </div>
          )}

          <div className="mb-3 flex flex-wrap gap-2 text-xs" aria-label="Resumen del día">
            <Badge color="emerald" label={`Presentes ${counts.presente}`} />
            <Badge color="red" label={`Ausentes ${counts.ausente}`} />
            <Badge color="amber" label={`Atrasados ${counts.atrasado}`} />
            <Badge color="blue" label={`Justificados ${counts.justificado}`} />
            {counts.sin > 0 && <Badge color="muted" label={`Sin registro ${counts.sin}`} />}
          </div>

          <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-card">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="hidden w-12 px-4 py-3 text-left sm:table-cell">N°</th>
                  <th className="px-3 py-3 text-left sm:px-4">Estudiante</th>
                  <th className="px-3 py-3 text-right sm:px-4">Estado</th>
                </tr>
              </thead>
              <tbody>
                {alumnosQ.data!.map((al) => {
                  const reg = mapByAlumno[al.id];
                  const nombre = [al.apellidos, al.nombres].map((x) => x?.trim()).filter(Boolean).join(", ") || "—";
                  return (
                    <tr key={al.id} className="border-t border-border">
                      <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">{al.numero_lista ?? "—"}</td>
                      <td className="px-3 py-2.5 font-medium sm:px-4">{nombre}</td>
                      <td className="px-3 py-2.5 sm:px-4">
                        <div className="flex gap-1 justify-end sm:gap-1.5">
                          {ESTADOS.map((e) => {
                            const Icon = e.icon;
                            const active = reg?.estado === e.v;
                            return (
                              <button
                                key={e.v}
                                type="button"
                                onClick={() => setEstado.mutate({ alumnoId: al.id, estado: e.v })}
                                aria-pressed={active}
                                aria-label={`${ETIQUETA_ESTADO[e.v]}: ${nombre}`}
                                className={`flex h-10 w-10 flex-col items-center justify-center rounded-xl text-[10px] font-bold leading-none transition-all sm:h-9 sm:w-11 ${
                                  active ? `${e.cls} ring-2 ring-current` : "bg-surface-2 text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                                }`}
                                title={ETIQUETA_ESTADO[e.v]}
                              >
                                <Icon className="h-4 w-4" />
                                <span className="mt-0.5">{e.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <EventosBloque
            colegioId={colegioId!}
            cursoId={cursoId}
            fecha={fecha}
            alumnos={alumnosQ.data ?? []}
          />
        </>
      )}
    </div>
  );
}

function Badge({ color, label }: { color: "emerald" | "red" | "amber" | "blue" | "muted"; label: string }) {
  const cls = {
    emerald: "bg-success/15 text-success",
    red: "bg-destructive/15 text-destructive",
    amber: "bg-warning/15 text-warning",
    blue: "bg-info/15 text-info",
    muted: "bg-surface-2 text-muted-foreground",
  }[color];
  return <span className={`rounded-full px-3 py-1 font-semibold ${cls}`}>{label}</span>;
}

type EventoTipo = "retiro" | "atraso" | "salida_temprana" | "observacion" | "ausencia_parcial";
const EVENTO_LABELS: Record<EventoTipo, string> = {
  retiro: "Retiro",
  atraso: "Atraso",
  salida_temprana: "Salida temprana",
  ausencia_parcial: "Ausencia parcial",
  observacion: "Observación",
};

interface SlotMio { id: string; slot: number; asignatura_id: string | null; docente_id: string | null; asistente_id: string | null }
interface Bloque { id: string; nombre: string; hora: string; orden: number }
interface Evento {
  id: string; alumno_id: string; slot: number; tipo: EventoTipo; observacion: string | null;
  docente_id: string | null; asignatura_id: string | null;
}

function EventosBloque({ colegioId, cursoId, fecha, alumnos }: {
  colegioId: string; cursoId: string; fecha: string;
  alumnos: { id: string; nombres: string; apellidos: string; numero_lista: number | null }[];
}) {
  const { confirmar, dialogo } = useConfirmacion();
  const qc = useQueryClient();
  const { data: docente } = useMyDocente();
  const [dialogOpen, setDialogOpen] = useState(false);
  const jsDay = new Date(fecha + "T12:00:00").getDay();
  const dia = jsDay === 0 ? 0 : jsDay - 1;

  const bloquesQ = useQuery({
    queryKey: ["bloques", colegioId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bloques").select("id, nombre, hora, orden, tipo").eq("colegio_id", colegioId).order("orden");
      if (error) throw error;
      return (data ?? []) as Bloque[];
    },
  });

  const misSlotsQ = useQuery({
    queryKey: ["mis-slots-curso", cursoId, docente?.id, dia],
    enabled: !!docente?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_slots")
        .select("id, slot, asignatura_id, docente_id, asistente_id")
        .eq("curso_id", cursoId)
        .eq("dia", dia)
        .or(`docente_id.eq.${docente!.id},asistente_id.eq.${docente!.id}`);
      if (error) throw error;
      return (data ?? []) as SlotMio[];
    },
  });

  const eventosQ = useQuery({
    queryKey: ["eventos-bloque", cursoId, fecha],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("eventos_bloque")
        .select("id, alumno_id, slot, tipo, observacion, docente_id, asignatura_id")
        .eq("curso_id", cursoId).eq("fecha", fecha)
        .order("slot");
      if (error) throw error;
      return (data ?? []) as Evento[];
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("eventos_bloque").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["eventos-bloque", cursoId, fecha] }),
    onError: (e) => toast.error(handleDbError(e)),
  });

  const slotsDisponibles = misSlotsQ.data ?? [];
  const bMap = Object.fromEntries((bloquesQ.data ?? []).map((b) => [b.orden, b]));
  const aMap = Object.fromEntries(alumnos.map((a) => [a.id, a]));

  return (
    <div className="mt-6">
      {dialogo}
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold">Eventos por bloque</h3>
          <p className="text-xs text-muted-foreground">Retiros, atrasos y observaciones que NO modifican la asistencia oficial del día.</p>
        </div>
        <Button
          size="sm"
          onClick={() => setDialogOpen(true)}
          disabled={slotsDisponibles.length === 0 || alumnos.length === 0}
          title={slotsDisponibles.length === 0 ? "No tienes clases asignadas a este curso este día" : undefined}
        >
          <Plus className="w-4 h-4 mr-1.5" /> Nuevo evento
        </Button>
      </div>

      {(eventosQ.data ?? []).length === 0 ? (
        <div className="text-xs text-muted-foreground bg-surface border border-border rounded-2xl p-4 shadow-card">
          Sin eventos registrados este día.
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-card">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">Bloque</th>
                <th className="text-left px-3 py-2">Alumno</th>
                <th className="text-left px-3 py-2">Tipo</th>
                <th className="text-left px-3 py-2">Observación</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {(eventosQ.data ?? []).map((ev) => (
                <tr key={ev.id} className="border-t border-border">
                  <td className="px-3 py-2 text-xs">{bMap[ev.slot]?.hora ?? `Bloque ${ev.slot + 1}`}</td>
                  <td className="px-3 py-2">{aMap[ev.alumno_id] ? `${aMap[ev.alumno_id].apellidos}, ${aMap[ev.alumno_id].nombres}` : "—"}</td>
                  <td className="px-3 py-2">
                    <span className="px-2 py-0.5 rounded text-xs bg-surface-2">{EVENTO_LABELS[ev.tipo]}</span>
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{ev.observacion ?? "—"}</td>
                  <td className="px-3 py-2 text-right">
                    <Button aria-label="Eliminar" size="icon" variant="ghost" onClick={async () => { if (await confirmar({ titulo: "¿Eliminar este evento del bloque?", accion: "Eliminar", peligro: true })) remove.mutate(ev.id); }}><Trash2 className="w-4 h-4" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {slotsDisponibles.length === 0 && docente && (
        <div className="mt-2 text-xs text-warning flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" /> No tienes bloques asignados a este curso este día.
        </div>
      )}

      <EventoDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        slots={slotsDisponibles}
        bloques={bloquesQ.data ?? []}
        alumnos={alumnos}
        onSubmit={async (payload) => {
          try {
            const { error } = await supabase.from("eventos_bloque").insert({
              colegio_id: colegioId, curso_id: cursoId, fecha,
              alumno_id: payload.alumno_id, slot: payload.slot, tipo: payload.tipo,
              asignatura_id: payload.asignatura_id, docente_id: docente?.id ?? null,
              observacion: payload.observacion || null, registrado_por: docente?.id ?? null,
            } as never);
            if (error) throw error;
            toast.success("Evento registrado");
            setDialogOpen(false);
            qc.invalidateQueries({ queryKey: ["eventos-bloque", cursoId, fecha] });
          } catch (e) { toast.error(handleDbError(e)); }
        }}
      />
    </div>
  );
}

function EventoDialog({ open, onClose, slots, bloques, alumnos, onSubmit }: {
  open: boolean; onClose: () => void;
  slots: SlotMio[]; bloques: Bloque[];
  alumnos: { id: string; nombres: string; apellidos: string; numero_lista: number | null }[];
  onSubmit: (p: { alumno_id: string; slot: number; tipo: EventoTipo; asignatura_id: string | null; observacion: string }) => void;
}) {
  const [alumnoId, setAlumnoId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [tipo, setTipo] = useState<EventoTipo>("retiro");
  const [obs, setObs] = useState("");
  const bMap = Object.fromEntries(bloques.map((b) => [b.orden, b]));
  const selected = slots.find((s) => s.id === slotId);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); setAlumnoId(""); setSlotId(""); setObs(""); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuevo evento de bloque</DialogTitle></DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!alumnoId || !selected) return;
            onSubmit({ alumno_id: alumnoId, slot: selected.slot, tipo, asignatura_id: selected.asignatura_id, observacion: obs });
          }}
        >
          <div className="space-y-1.5">
            <Label>Bloque</Label>
            <Select value={slotId} onValueChange={setSlotId}>
              <SelectTrigger><SelectValue placeholder="Selecciona un bloque" /></SelectTrigger>
              <SelectContent>
                {slots.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {bMap[s.slot]?.hora ?? `Bloque ${s.slot + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Alumno</Label>
            <Select value={alumnoId} onValueChange={setAlumnoId}>
              <SelectTrigger><SelectValue placeholder="Selecciona un alumno" /></SelectTrigger>
              <SelectContent>
                {alumnos.map((a) => <SelectItem key={a.id} value={a.id}>{a.apellidos}, {a.nombres}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Tipo</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as EventoTipo)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(EVENTO_LABELS) as EventoTipo[]).map((t) => (
                  <SelectItem key={t} value={t}>{EVENTO_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Observación</Label>
            <Textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={!alumnoId || !slotId}>Registrar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
