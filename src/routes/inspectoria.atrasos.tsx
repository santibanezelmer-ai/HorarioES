import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Clock, LogOut } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { DataTable } from "@/components/institucional";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ordenarPorCursoYLista } from "@/lib/orden-alumnos";

/** «Apellidos, Nombres» sin mostrar undefined/null. */
const nombreAlumno = (al?: { apellidos?: string | null; nombres?: string | null } | null) =>
  al ? [al.apellidos, al.nombres].map((x) => x?.trim()).filter(Boolean).join(", ") || "—" : "—";

export const Route = createFileRoute("/inspectoria/atrasos")({
  head: () => ({ meta: [{ title: "Atrasos y retiros — Inspectoría" }] }),
  component: AtrasosPage,
});

interface Alumno { id: string; nombres: string; apellidos: string; curso_id: string | null; numero_lista: number | null }
interface Curso { id: string; nombre: string }
interface Atraso {
  id: string; alumno_id: string; curso_id: string | null; fecha: string;
  hora: string | null; motivo: string | null; justificado: boolean;
}
interface Retiro {
  id: string; alumno_id: string; curso_id: string | null; fecha: string;
  hora: string | null; retirado_por: string | null; motivo: string | null;
}

function AtrasosPage() {
  const { profile, user } = useAuth();
  const colegioId = profile?.colegio_id;
  const qc = useQueryClient();
  const [tab, setTab] = useState<"atrasos" | "retiros">("atrasos");
  const today = new Date().toISOString().slice(0, 10);
  const [fechaFiltro, setFechaFiltro] = useState(today);
  const [showForm, setShowForm] = useState(false);
  const [porEliminar, setPorEliminar] = useState<{ table: "atrasos" | "retiros"; id: string } | null>(null);

  const { data: cursos = [] } = useQuery({
    queryKey: ["cursos-min", colegioId], enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase.from("cursos").select("id, nombre, nivel, prof_jefe_id").eq("colegio_id", colegioId!).order("nombre");
      if (error) throw error;
      return data as Curso[];
    },
  });

  const { data: alumnos = [] } = useQuery({
    queryKey: ["alumnos-min", colegioId], enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase.from("alumnos")
        .select("id, nombres, apellidos, curso_id, numero_lista")
        .eq("colegio_id", colegioId!)
        .is("retirado_en", null)
        // Mismo orden que el resto de la aplicación: número de lista y luego apellido.
        .order("numero_lista", { nullsFirst: false })
        .order("apellidos");
      if (error) throw error;
      return data as Alumno[];
    },
  });

  const cursoMap = useMemo(() => Object.fromEntries(cursos.map((c) => [c.id, c])), [cursos]);
  const alumnoMap = useMemo(() => Object.fromEntries(alumnos.map((a) => [a.id, a])), [alumnos]);
  // Selector: agrupado por curso y, dentro de cada curso, por número de lista.
  const alumnosSelector = useMemo(() => ordenarPorCursoYLista(alumnos, cursos), [alumnos, cursos]);

  const { data: atrasos = [] } = useQuery({
    queryKey: ["atrasos", colegioId, fechaFiltro], enabled: !!colegioId && tab === "atrasos",
    queryFn: async () => {
      const { data, error } = await supabase.from("atrasos")
        .select("id, alumno_id, curso_id, fecha, hora, motivo, justificado")
        .eq("colegio_id", colegioId!).eq("fecha", fechaFiltro).order("hora", { nullsFirst: false });
      if (error) throw error;
      return data as Atraso[];
    },
  });

  const { data: retiros = [] } = useQuery({
    queryKey: ["retiros", colegioId, fechaFiltro], enabled: !!colegioId && tab === "retiros",
    queryFn: async () => {
      const { data, error } = await supabase.from("retiros")
        .select("id, alumno_id, curso_id, fecha, hora, retirado_por, motivo")
        .eq("colegio_id", colegioId!).eq("fecha", fechaFiltro).order("hora", { nullsFirst: false });
      if (error) throw error;
      return data as Retiro[];
    },
  });

  const createAtraso = useMutation({
    mutationFn: async (p: { alumno_id: string; hora: string; motivo: string }) => {
      const al = alumnoMap[p.alumno_id];
      const { error } = await supabase.from("atrasos").insert({
        colegio_id: colegioId!, alumno_id: p.alumno_id, curso_id: al?.curso_id ?? null,
        fecha: fechaFiltro, hora: p.hora || null, motivo: p.motivo || null,
        registrado_por: user?.id,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["atrasos"] }); setShowForm(false); toast.success("Atraso registrado"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const createRetiro = useMutation({
    mutationFn: async (p: { alumno_id: string; hora: string; retirado_por: string; motivo: string }) => {
      const al = alumnoMap[p.alumno_id];
      const { error } = await supabase.from("retiros").insert({
        colegio_id: colegioId!, alumno_id: p.alumno_id, curso_id: al?.curso_id ?? null,
        fecha: fechaFiltro, hora: p.hora || null, retirado_por: p.retirado_por || null,
        motivo: p.motivo || null, registrado_por: user?.id,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["retiros"] }); setShowForm(false); toast.success("Retiro registrado"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleJustif = useMutation({
    mutationFn: async (a: Atraso) => {
      const { error } = await supabase.from("atrasos").update({ justificado: !a.justificado }).eq("id", a.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["atrasos"] }),
  });

  const remove = useMutation({
    mutationFn: async ({ table, id }: { table: "atrasos" | "retiros"; id: string }) => {
      const { error } = await supabase.from(table).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, v) => qc.invalidateQueries({ queryKey: [v.table] }),
  });

  return (
    <div>
      <PageHeader
        title="Atrasos y retiros"
        subtitle="Registro diario y seguimiento"
        actions={
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Fecha"
              type="date" value={fechaFiltro} onChange={(e) => setFechaFiltro(e.target.value)}
              className="bg-surface border border-border rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
            />
            <Button onClick={() => setShowForm(true)}>
              <Plus className="w-4 h-4" /> {tab === "atrasos" ? "Registrar atraso" : "Registrar retiro"}
            </Button>
          </div>
        }
      />

      <div role="tablist" aria-label="Tipo de registro" className="mb-4 inline-flex rounded-xl bg-surface-3 p-1">
        {(["atrasos", "retiros"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`flex min-h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition ${tab === t ? "bg-surface text-primary shadow-card" : "text-muted-foreground hover:text-foreground"}`}>
            {t === "atrasos" ? <Clock className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
            {t === "atrasos" ? `Atrasos (${atrasos.length})` : `Retiros (${retiros.length})`}
          </button>
        ))}
      </div>

      {showForm && (
        <RegistroForm
          tipo={tab} alumnos={alumnosSelector} cursoMap={cursoMap}
          onCancel={() => setShowForm(false)}
          onSubmit={(p) => tab === "atrasos" ? createAtraso.mutate(p as never) : createRetiro.mutate(p as never)}
        />
      )}

      {tab === "atrasos" ? (
        atrasos.length === 0 ? (
          <EmptyState icon={Clock} title="Sin atrasos en esta fecha" description="Registra el primer atraso del día." />
        ) : (
          <DataTable<Atraso>
            filas={atrasos}
            claveFila={(a) => a.id}
            columnas={[
              { id: "est", encabezado: "Estudiante", movil: "principal", className: "font-medium", celda: (a) => nombreAlumno(alumnoMap[a.alumno_id]) },
              { id: "hora", encabezado: "Hora", className: "font-mono text-xs md:w-20", celda: (a) => a.hora?.slice(0, 5) ?? "—" },
              { id: "curso", encabezado: "Curso", className: "text-muted-foreground", celda: (a) => (a.curso_id ? cursoMap[a.curso_id]?.nombre : null) ?? "—" },
              { id: "motivo", encabezado: "Motivo", className: "text-muted-foreground", celda: (a) => a.motivo || "—" },
              {
                id: "just", encabezado: "Justificado", className: "md:text-center",
                celda: (a) => (
                  <input type="checkbox" aria-label="Justificado" className="h-5 w-5 accent-[var(--primary)]" checked={a.justificado} onChange={() => toggleJustif.mutate(a)} />
                ),
              },
              {
                id: "acc", encabezado: "Acciones", className: "md:text-right",
                celda: (a) => (
                  <button type="button" aria-label="Eliminar atraso" onClick={() => setPorEliminar({ table: "atrasos", id: a.id })}
                    className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ),
              },
            ]}
          />
        )
      ) : (
        retiros.length === 0 ? (
          <EmptyState icon={LogOut} title="Sin retiros en esta fecha" description="Registra el primer retiro del día." />
        ) : (
          <DataTable<Retiro>
            filas={retiros}
            claveFila={(r) => r.id}
            columnas={[
              { id: "est", encabezado: "Estudiante", movil: "principal", className: "font-medium", celda: (r) => nombreAlumno(alumnoMap[r.alumno_id]) },
              { id: "hora", encabezado: "Hora", className: "font-mono text-xs md:w-20", celda: (r) => r.hora?.slice(0, 5) ?? "—" },
              { id: "curso", encabezado: "Curso", className: "text-muted-foreground", celda: (r) => (r.curso_id ? cursoMap[r.curso_id]?.nombre : null) ?? "—" },
              { id: "retira", encabezado: "Retira", celda: (r) => r.retirado_por || "—" },
              { id: "motivo", encabezado: "Motivo", className: "text-muted-foreground", celda: (r) => r.motivo || "—" },
              {
                id: "acc", encabezado: "Acciones", className: "md:text-right",
                celda: (r) => (
                  <button type="button" aria-label="Eliminar retiro" onClick={() => setPorEliminar({ table: "retiros", id: r.id })}
                    className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ),
              },
            ]}
          />
        )
      )}

      <AlertDialog open={!!porEliminar} onOpenChange={(v) => !v && setPorEliminar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este registro?</AlertDialogTitle>
            <AlertDialogDescription>
              Se quitará el {porEliminar?.table === "retiros" ? "retiro" : "atraso"} del registro del día.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (porEliminar) remove.mutate(porEliminar); setPorEliminar(null); }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RegistroForm({ tipo, alumnos, cursoMap, onCancel, onSubmit }: {
  tipo: "atrasos" | "retiros"; alumnos: Alumno[]; cursoMap: Record<string, Curso>;
  onCancel: () => void; onSubmit: (p: Record<string, string>) => void;
}) {
  const [alumnoId, setAlumnoId] = useState("");
  const [hora, setHora] = useState(new Date().toTimeString().slice(0, 5));
  const [retiradoPor, setRetiradoPor] = useState("");
  const [motivo, setMotivo] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!alumnoId) return;
        const base: Record<string, string> = { alumno_id: alumnoId, hora, motivo };
        if (tipo === "retiros") base.retirado_por = retiradoPor;
        onSubmit(base);
      }}
      className="bg-surface border border-border rounded-2xl p-4 mb-4 grid grid-cols-1 md:grid-cols-4 gap-2 shadow-card"
    >
      <select aria-label="Estudiante" required value={alumnoId} onChange={(e) => setAlumnoId(e.target.value)} className="md:col-span-2 bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
        <option value="">— Selecciona estudiante —</option>
        {alumnos.map((a) => (
          <option key={a.id} value={a.id}>
            {a.apellidos}, {a.nombres} {a.curso_id ? `· ${cursoMap[a.curso_id]?.nombre}` : ""}
          </option>
        ))}
      </select>
      <input aria-label="Hora" type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
      {tipo === "retiros" && (
        <input aria-label="Persona que retira" value={retiradoPor} onChange={(e) => setRetiradoPor(e.target.value)} placeholder="Persona que retira" className="bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
      )}
      <input aria-label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (opcional)" className="md:col-span-4 bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
      <div className="md:col-span-4 flex gap-2 justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
        <Button type="submit">Registrar</Button>
      </div>
    </form>
  );
}
