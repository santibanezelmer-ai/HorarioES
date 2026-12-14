import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, MessageSquare, ThumbsUp, Minus, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useMyDocente } from "@/lib/use-my-docente";
import {
  alumnosSeleccionables,
  cursosAsignados,
  cursosReemplazo,
  esSoloDocente,
  fechaChile,
  puedeEliminarAnotaciones,
  reemplazosVigentes,
  rolesEnColegio,
  type FilaReemplazo,
  type FilaRol,
} from "@/lib/convivencia-permisos";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";

import { Cargando, StatCard } from "@/components/institucional";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ordenarPorCursoYLista } from "@/lib/orden-alumnos";
export const Route = createFileRoute("/convivencia")({
  head: () => ({ meta: [{ title: "Anotaciones y convivencia" }] }),
  component: ConvivenciaPage,
});

interface Alumno { id: string; nombres: string; apellidos: string; curso_id: string | null; numero_lista: number | null }
interface Curso {
  id: string;
  nombre: string;
  prof_jefe_id: string | null;
}
interface Bloque {
  curso_id: string;
  docente_id: string | null;
  asistente_id: string | null;
  asignatura_id: string | null;
}
interface Anotacion {
  id: string; alumno_id: string; curso_id: string | null; fecha: string;
  tipo: "positiva" | "neutra" | "negativa"; categoria: string | null; descripcion: string;
}

const TIPO_STYLE: Record<string, string> = {
  positiva: "bg-success/10 text-success border-success/30",
  neutra: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/30",
  negativa: "bg-destructive/10 text-destructive border-destructive/30",
};

function ConvivenciaPage() {
  const { profile, user } = useAuth();
  const colegioId = profile?.colegio_id;
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [tipoFilter, setTipoFilter] = useState<string>("");
  const [cursoFilter, setCursoFilter] = useState<string>("");
  const [porEliminar, setPorEliminar] = useState<string | null>(null);
  // Roles del colegio activo (más superadmin global), con el mismo criterio que RLS.
  const { data: filasRol, isLoading: cargandoRoles } = useQuery({
    queryKey: ["roles-colegio", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role, colegio_id")
        .eq("user_id", user!.id);
      if (error) throw error;
      return (data ?? []) as FilaRol[];
    },
  });
  const roles = useMemo(() => rolesEnColegio(filasRol ?? [], colegioId), [filasRol, colegioId]);
  // Botón de eliminar solo cuando RLS lo permite (can_edit: superadmin, admin, editor, utp).
  // Dirección e inspectoría conservan sus permisos actuales, que no incluyen borrar.
  const puedeEliminar = !cargandoRoles && puedeEliminarAnotaciones(roles);
  const soloDocente = !cargandoRoles && esSoloDocente(roles);
  const { data: miDocente, isLoading: cargandoDocente } = useMyDocente();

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

  // Reemplazos vigentes del docente (decisión D): toma temporalmente los cursos del titular.
  // Fecha de Chile, igual que RLS; el período se vuelve a comprobar en reemplazosVigentes().
  const hoy = fechaChile();
  const { data: reemplazos = [], isLoading: cargandoReemplazos } = useQuery({
    queryKey: ["reemplazos-docente", colegioId, miDocente?.id, hoy],
    enabled: !!colegioId && soloDocente && !!miDocente?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reemplazantes")
        .select("docente_id, titular_id, colegio_id, fecha_inicio, fecha_fin, asignaturas")
        .eq("colegio_id", colegioId!)
        .eq("docente_id", miDocente!.id)
        .lte("fecha_inicio", hoy)
        .gte("fecha_fin", hoy);
      if (error) throw error;
      return (data ?? []) as FilaReemplazo[];
    },
  });
  const vigentes = useMemo(
    () => reemplazosVigentes(miDocente?.id, colegioId, reemplazos, hoy),
    [miDocente?.id, colegioId, reemplazos, hoy],
  );
  const titulares = useMemo(
    () => [...new Set(vigentes.map((r) => r.titular_id as string))].sort(),
    [vigentes],
  );

  // Bloques de horario propios y, si hay reemplazo vigente, los del titular (titular o asistente).
  // RLS solo entrega los del titular cuando el reemplazo es válido (c2_reemplazo_horario).
  const { data: bloques = [], isLoading: cargandoBloques } = useQuery({
    queryKey: ["bloques-docente", colegioId, miDocente?.id, titulares],
    enabled: !!colegioId && soloDocente && !!miDocente?.id && !cargandoReemplazos,
    queryFn: async () => {
      const ids = [miDocente!.id, ...titulares].join(",");
      const { data, error } = await supabase
        .from("schedule_slots")
        .select("curso_id, docente_id, asistente_id, asignatura_id")
        .eq("colegio_id", colegioId!)
        .or(`docente_id.in.(${ids}),asistente_id.in.(${ids})`);
      if (error) throw error;
      return data as Bloque[];
    },
  });
  const misCursos = useMemo(() => {
    const propios = cursosAsignados(miDocente?.id, cursos, bloques);
    for (const id of cursosReemplazo(vigentes, cursos, bloques)) propios.add(id);
    return propios;
  }, [miDocente?.id, cursos, bloques, vigentes]);
  const cargandoAsignacion =
    soloDocente &&
    (cargandoDocente || (!!miDocente?.id && (cargandoReemplazos || cargandoBloques)));
  const cursosVisibles = useMemo(
    () => (soloDocente ? cursos.filter((c) => misCursos.has(c.id)) : cursos),
    [soloDocente, cursos, misCursos],
  );
  const sinCursos = soloDocente && !cargandoAsignacion && misCursos.size === 0;

  const cursoMap = useMemo(() => Object.fromEntries(cursos.map((c) => [c.id, c])), [cursos]);
  const alumnoMap = useMemo(() => Object.fromEntries(alumnos.map((a) => [a.id, a])), [alumnos]);
  // Selector: agrupado por curso y, dentro de cada curso, por número de lista.
  // El docente solo elige alumnos de sus cursos (RLS C2 rechaza los demás).
  const alumnosSelector = useMemo(
    () => ordenarPorCursoYLista(alumnosSeleccionables(alumnos, soloDocente, misCursos), cursos),
    [alumnos, cursos, soloDocente, misCursos],
  );

  const { data: anotaciones = [], isLoading } = useQuery({
    queryKey: ["anotaciones", colegioId], enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase.from("anotaciones")
        .select("id, alumno_id, curso_id, fecha, tipo, categoria, descripcion")
        .eq("colegio_id", colegioId!).order("fecha", { ascending: false }).limit(500);
      if (error) throw error;
      return data as Anotacion[];
    },
  });

  const filtered = useMemo(() => anotaciones.filter((a) =>
    (!tipoFilter || a.tipo === tipoFilter) && (!cursoFilter || a.curso_id === cursoFilter)
  ), [anotaciones, tipoFilter, cursoFilter]);

  const create = useMutation({
    mutationFn: async (p: { alumno_id: string; tipo: string; categoria: string; descripcion: string }) => {
      const al = alumnoMap[p.alumno_id];
      const { error } = await supabase.from("anotaciones").insert({
        colegio_id: colegioId!, alumno_id: p.alumno_id, curso_id: al?.curso_id ?? null,
        tipo: p.tipo, categoria: p.categoria || null, descripcion: p.descripcion,
        registrado_por: user?.id,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["anotaciones"] }); setShowForm(false); toast.success("Anotación registrada"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("anotaciones").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["anotaciones"] }),
  });

  const counts = useMemo(() => ({
    positiva: anotaciones.filter((a) => a.tipo === "positiva").length,
    neutra: anotaciones.filter((a) => a.tipo === "neutra").length,
    negativa: anotaciones.filter((a) => a.tipo === "negativa").length,
  }), [anotaciones]);

  return (
    <div>
      <PageHeader
        title="Convivencia escolar"
        subtitle="Anotaciones positivas, neutras y negativas"
        actions={
          <Button
            onClick={() => setShowForm(true)}
            disabled={cargandoRoles || cargandoAsignacion || sinCursos}
          >
            <Plus className="w-4 h-4" /> Nueva anotación
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
        <StatCard icon={ThumbsUp} label="Positivas" value={counts.positiva} description="Reconocimientos registrados" tono="exito" />
        <StatCard icon={Minus} label="Neutras" value={counts.neutra} description="Observaciones informativas" tono="neutral" />
        <StatCard icon={ThumbsDown} label="Negativas" value={counts.negativa} description="Faltas registradas"
          tono={counts.negativa ? "advertencia" : "exito"} interpretacion={counts.negativa ? undefined : "Sin anotaciones negativas"} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label="Filtrar por tipo" value={tipoFilter} onChange={(e) => setTipoFilter(e.target.value)} className="bg-surface border border-border rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
          <option value="">Todos los tipos</option>
          <option value="positiva">Positivas</option>
          <option value="neutra">Neutras</option>
          <option value="negativa">Negativas</option>
        </select>
        <select aria-label="Filtrar por curso" value={cursoFilter} onChange={(e) => setCursoFilter(e.target.value)} className="bg-surface border border-border rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
          <option value="">Todos los cursos</option>
          {cursosVisibles.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </div>

      {sinCursos && (
        <div
          role="status"
          className="mb-4 rounded-2xl border border-border bg-surface p-4 text-sm text-muted-foreground"
        >
          No tienes cursos asignados (profesor jefe, bloques de horario o reemplazo vigente). Para registrar anotaciones,
          pide a dirección o UTP que te asignen en el horario o como profesor jefe.
        </div>
      )}

      {showForm && !sinCursos && (
        <AnotacionForm alumnos={alumnosSelector} cursoMap={cursoMap} onCancel={() => setShowForm(false)} onSubmit={(p) => create.mutate(p)} />
      )}

      {isLoading ? (
        <Cargando texto="Cargando…" />
      ) : filtered.length === 0 ? (
        <EmptyState icon={MessageSquare} title="Sin anotaciones" description="Registra la primera anotación de convivencia." />
      ) : (
        <div className="space-y-2">
          {filtered.map((a) => {
            const al = alumnoMap[a.alumno_id];
            return (
              <div key={a.id} className={`rounded-2xl border p-4 ${TIPO_STYLE[a.tipo]}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <span className="font-semibold">{al ? [al.apellidos, al.nombres].filter(Boolean).join(", ") || "—" : "—"}</span>
                      {a.curso_id && <span className="text-muted-foreground">· {cursoMap[a.curso_id]?.nombre ?? "—"}</span>}
                      <span className="text-muted-foreground">· {new Date(a.fecha).toLocaleDateString("es-CL")}</span>
                      {a.categoria && <span className="px-1.5 py-0.5 rounded bg-surface text-foreground text-[10px]">{a.categoria}</span>}
                    </div>
                    <p className="text-sm mt-1 text-foreground">{a.descripcion}</p>
                  </div>
                  {puedeEliminar && (
                    <button
                      type="button"
                      aria-label="Eliminar anotación"
                      onClick={() => setPorEliminar(a.id)}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AlertDialog open={!!porEliminar} onOpenChange={(v) => !v && setPorEliminar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta anotación?</AlertDialogTitle>
            <AlertDialogDescription>La anotación se quitará del registro de convivencia del estudiante.</AlertDialogDescription>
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

function AnotacionForm({ alumnos, cursoMap, onCancel, onSubmit }: {
  alumnos: Alumno[]; cursoMap: Record<string, Curso>;
  onCancel: () => void;
  onSubmit: (p: { alumno_id: string; tipo: string; categoria: string; descripcion: string }) => void;
}) {
  const [alumnoId, setAlumnoId] = useState("");
  const [tipo, setTipo] = useState("neutra");
  const [categoria, setCategoria] = useState("");
  const [descripcion, setDescripcion] = useState("");

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (!alumnoId || !descripcion) return; onSubmit({ alumno_id: alumnoId, tipo, categoria, descripcion }); }}
      className="bg-surface border border-border rounded-2xl p-4 mb-4 grid grid-cols-1 md:grid-cols-6 gap-2 shadow-card"
    >
      <select aria-label="Estudiante" required value={alumnoId} onChange={(e) => setAlumnoId(e.target.value)} className="md:col-span-3 bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
        <option value="">— Selecciona estudiante —</option>
        {alumnos.map((a) => (
          <option key={a.id} value={a.id}>
            {a.apellidos}, {a.nombres} {a.curso_id ? `· ${cursoMap[a.curso_id]?.nombre}` : ""}
          </option>
        ))}
      </select>
      <select aria-label="Tipo de anotación" value={tipo} onChange={(e) => setTipo(e.target.value)} className="bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
        <option value="positiva">Positiva</option>
        <option value="neutra">Neutra</option>
        <option value="negativa">Negativa</option>
      </select>
      <input aria-label="Categoría" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Categoría" className="md:col-span-2 bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
      <textarea aria-label="Descripción" required value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Descripción de la anotación" className="md:col-span-6 bg-surface-2 border border-border rounded-xl px-2 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" rows={3} />
      <div className="md:col-span-6 flex gap-2 justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
        <Button type="submit">Registrar</Button>
      </div>
    </form>
  );
}
