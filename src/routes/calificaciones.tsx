import { createFileRoute, Link } from "@tanstack/react-router";
import { enParalelo } from "@/lib/concurrencia";
import { useState, useMemo, useEffect, useSyncExternalStore } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  NotebookPen,
  Plus,
  Trash2,
  Pencil,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useCursosVisibles } from "@/lib/use-cursos-visibles";
import { useColegioConfig } from "@/lib/use-colegio-config";
import { aniosConPeriodos, semestresDelAnio } from "@/lib/informes-config";
import { fechaCorta, hoyLocal } from "@/lib/informes-fichas";
import {
  NOMBRE_VISTA,
  ajustarInicio,
  formatoPromedio,
  inicioDelGrupo,
  promedioPlanilla,
  rangoEvaluaciones,
  resumenAnualAlumno,
  separarPorPeriodo,
  vistaDeFecha,
  vistaInicial,
  type EvaluacionesPorPeriodo,
  type VistaCalificaciones,
} from "@/lib/calificaciones-vista";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { handleDbError } from "@/lib/db-errors";
import { cn } from "@/lib/utils";

import { Cargando, useConfirmacion } from "@/components/institucional";
export const Route = createFileRoute("/calificaciones")({
  head: () => ({ meta: [{ title: "Calificaciones — HorarioES" }] }),
  component: CalificacionesPage,
});

interface Alumno {
  id: string;
  nombres: string;
  apellidos: string;
  numero_lista: number | null;
}
interface Asignatura {
  id: string;
  nombre: string;
  color: string;
}
interface Nota {
  id: string;
  alumno_id: string;
  nota: number;
  descripcion: string | null;
  fecha: string;
  ponderacion: number;
}

interface Evaluacion {
  key: string;
  descripcion: string;
  fecha: string;
  ponderacion: number;
  notas: Record<string, Nota>; // alumno_id -> nota
}

type DialogState = { mode: "new" } | { mode: "edit"; evalKey: string };

const evalKeyOf = (descripcion: string, fecha: string, ponderacion: number) =>
  `${descripcion}__${fecha}__${ponderacion}`;

const nombreAlumno = (al: Alumno) =>
  [al.apellidos, al.nombres]
    .map((x) => x?.trim())
    .filter(Boolean)
    .join(", ") || "—";

// Columnas de evaluaciones por grupo según el ancho: 10 en escritorio, 6 en tableta y 3 en teléfono.
// En escritorio caben todas las evaluaciones habituales de un semestre en una sola página, y la
// planilla nunca necesita desplazamiento horizontal.
const CONSULTA_ESCRITORIO = "(min-width: 1024px)";
const CONSULTA_TABLETA = "(min-width: 640px)";
function useColumnasPorGrupo(): number {
  return useSyncExternalStore(
    (avisar) => {
      const consultas = [
        window.matchMedia(CONSULTA_ESCRITORIO),
        window.matchMedia(CONSULTA_TABLETA),
      ];
      consultas.forEach((mq) => mq.addEventListener("change", avisar));
      return () => consultas.forEach((mq) => mq.removeEventListener("change", avisar));
    },
    () =>
      window.matchMedia(CONSULTA_ESCRITORIO).matches
        ? 10
        : window.matchMedia(CONSULTA_TABLETA).matches
          ? 6
          : 3,
    () => 10,
  );
}

function CalificacionesPage() {
  const { confirmar, dialogo } = useConfirmacion();
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const qc = useQueryClient();
  const cursos = useCursosVisibles();
  const cfg = useColegioConfig();
  const hoy = hoyLocal();
  const [cursoId, setCursoId] = useState("");
  const [asigId, setAsigId] = useState("");
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [anio, setAnio] = useState<number | null>(null);
  const [vista, setVista] = useState<VistaCalificaciones | null>(null);
  const [inicio, setInicio] = useState(0);
  /** Evaluación recién guardada que hay que dejar a la vista (su semestre y su grupo). */
  const [foco, setFoco] = useState<string | null>(null);
  const columnas = useColumnasPorGrupo();

  const asigQ = useQuery({
    queryKey: ["asignaturas-visibles", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("asignaturas")
        .select("id, nombre, color")
        .eq("colegio_id", colegioId!)
        .order("orden");
      if (error) throw error;
      return (data ?? []) as Asignatura[];
    },
  });

  const alumnosQ = useQuery({
    queryKey: ["alumnos", cursoId],
    enabled: !!cursoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alumnos")
        .select("id, nombres, apellidos, numero_lista")
        .eq("curso_id", cursoId)
        .is("retirado_en", null)
        .order("numero_lista", { nullsFirst: false })
        .order("apellidos");
      if (error) throw error;
      return (data ?? []) as Alumno[];
    },
  });

  const notasQ = useQuery({
    queryKey: ["calificaciones", cursoId, asigId],
    enabled: !!cursoId && !!asigId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("calificaciones")
        .select("id, alumno_id, nota, descripcion, fecha, ponderacion")
        .eq("curso_id", cursoId)
        .eq("asignatura_id", asigId)
        .order("fecha", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Nota[];
    },
  });

  // Agrupa notas en evaluaciones (columnas)
  const evaluaciones = useMemo<Evaluacion[]>(() => {
    const map = new Map<string, Evaluacion>();
    (notasQ.data ?? []).forEach((n) => {
      const desc = n.descripcion ?? "Sin descripción";
      const pond = Number(n.ponderacion ?? 1);
      const key = evalKeyOf(desc, n.fecha, pond);
      let ev = map.get(key);
      if (!ev) {
        ev = { key, descripcion: desc, fecha: n.fecha, ponderacion: pond, notas: {} };
        map.set(key, ev);
      }
      ev.notas[n.alumno_id] = n;
    });
    return Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [notasQ.data]);

  const evalByKey = useMemo(() => {
    const m: Record<string, Evaluacion> = {};
    evaluaciones.forEach((e) => {
      m[e.key] = e;
    });
    return m;
  }, [evaluaciones]);

  // Semestres del año: los «Períodos académicos» de Configuración institucional.
  const anios = useMemo(() => aniosConPeriodos(cfg.data?.periodos), [cfg.data?.periodos]);
  const anioSel = anio ?? anios.find((a) => a === Number(hoy.slice(0, 4))) ?? anios[0] ?? null;
  const semestres = anioSel ? semestresDelAnio(cfg.data?.periodos, anioSel) : null;
  const anioEscolar = semestres?.ok ? semestres.anio : null;

  const porPeriodo = useMemo(
    () => (anioEscolar ? separarPorPeriodo(evaluaciones, anioEscolar) : null),
    [evaluaciones, anioEscolar],
  );

  // Vista elegida; «Fuera de semestres» solo existe mientras haya evaluaciones fuera de ellos.
  const vistaBase: VistaCalificaciones = anioEscolar ? vistaInicial(hoy, anioEscolar) : "s1";
  const vistaSel: VistaCalificaciones =
    vista === "fuera" && !porPeriodo?.fuera.length ? vistaBase : (vista ?? vistaBase);
  const evalsVista: Evaluacion[] = !porPeriodo
    ? evaluaciones // sin semestres configurados: todas, como antes
    : vistaSel === "anual"
      ? []
      : porPeriodo[vistaSel];
  const rango = rangoEvaluaciones(inicio, evalsVista.length, columnas);
  const visibles = evalsVista.slice(rango.inicio, rango.fin);

  // Tras eliminar evaluaciones o cambiar el ancho, el grupo visible sigue siendo válido.
  useEffect(() => {
    const ajustado = ajustarInicio(inicio, evalsVista.length, columnas);
    if (ajustado !== inicio) setInicio(ajustado);
  }, [inicio, evalsVista.length, columnas]);

  // Al guardar, deja a la vista la evaluación guardada (su semestre y su grupo).
  useEffect(() => {
    if (!foco || notasQ.isFetching) return;
    const ev = evalByKey[foco];
    setFoco(null);
    if (!ev) return;
    const v = anioEscolar ? vistaDeFecha(ev.fecha, anioEscolar) : null;
    const lista = !porPeriodo || !v || v === "anual" ? evaluaciones : porPeriodo[v];
    if (v) setVista(v);
    setInicio(
      inicioDelGrupo(
        lista.findIndex((e) => e.key === foco),
        columnas,
      ),
    );
  }, [foco, notasQ.isFetching, evalByKey, anioEscolar, porPeriodo, evaluaciones, columnas]);

  const elegirVista = (v: VistaCalificaciones) => {
    setVista(v);
    setInicio(0);
  };
  const elegirCurso = (v: string) => {
    setCursoId(v);
    setInicio(0);
  };
  const elegirAsignatura = (v: string) => {
    setAsigId(v);
    setInicio(0);
  };
  const elegirAnio = (v: string) => {
    setAnio(Number(v));
    setVista(null);
    setInicio(0);
  };

  const invalidateNotas = () =>
    qc.invalidateQueries({ queryKey: ["calificaciones", cursoId, asigId] });

  const shortFecha = (f: string) => {
    const [, m, d] = f.split("-");
    return d && m ? `${d}/${m}` : f;
  };

  const saveEval = useMutation({
    mutationFn: async (payload: {
      original?: Evaluacion;
      descripcion: string;
      fecha: string;
      ponderacion: number;
      notas: Record<string, number | null>; // alumno_id -> nota (null = eliminar/sin nota)
    }) => {
      if (!colegioId) throw new Error("Sin colegio");
      const { original, descripcion, fecha, ponderacion, notas } = payload;

      const toInsert: Array<{
        colegio_id: string;
        curso_id: string;
        alumno_id: string;
        asignatura_id: string;
        nota: number;
        descripcion: string;
        fecha: string;
        ponderacion: number;
      }> = [];
      const toUpdate: Array<{
        id: string;
        nota: number;
        descripcion: string;
        fecha: string;
        ponderacion: number;
      }> = [];
      const toDelete: string[] = [];

      for (const [alumnoId, nota] of Object.entries(notas)) {
        const existing = original?.notas[alumnoId];
        if (nota == null) {
          if (existing) toDelete.push(existing.id);
        } else if (existing) {
          toUpdate.push({ id: existing.id, nota, descripcion, fecha, ponderacion });
        } else {
          toInsert.push({
            colegio_id: colegioId,
            curso_id: cursoId,
            alumno_id: alumnoId,
            asignatura_id: asigId,
            nota,
            descripcion,
            fecha,
            ponderacion,
          });
        }
      }

      // Si renombran/cambian fecha/ponderación sin tocar la nota, también propagar
      if (original) {
        const metaChanged =
          original.descripcion !== descripcion ||
          original.fecha !== fecha ||
          original.ponderacion !== ponderacion;
        if (metaChanged) {
          for (const [alumnoId, existing] of Object.entries(original.notas)) {
            if (alumnoId in notas) continue; // ya manejado arriba
            toUpdate.push({
              id: existing.id,
              nota: Number(existing.nota),
              descripcion,
              fecha,
              ponderacion,
            });
          }
        }
      }

      if (toInsert.length) {
        const { error } = await supabase.from("calificaciones").insert(toInsert as never);
        if (error) throw error;
      }
      // Antes: una actualización tras otra (N viajes secuenciales). Ahora hasta 6 a la vez.
      await enParalelo(toUpdate, 6, async (u) => {
        const { error } = await supabase
          .from("calificaciones")
          .update({
            nota: u.nota,
            descripcion: u.descripcion,
            fecha: u.fecha,
            ponderacion: u.ponderacion,
          } as never)
          .eq("id", u.id);
        if (error) throw error;
      });
      if (toDelete.length) {
        const { error } = await supabase.from("calificaciones").delete().in("id", toDelete);
        if (error) throw error;
      }
    },
    onSuccess: (_d, p) => {
      setFoco(evalKeyOf(p.descripcion, p.fecha, p.ponderacion));
      invalidateNotas();
      setDialog(null);
      toast.success("Evaluación guardada");
    },
    onError: (e) => toast.error(handleDbError(e)),
  });

  const delEval = useMutation({
    mutationFn: async (ev: Evaluacion) => {
      const ids = Object.values(ev.notas).map((n) => n.id);
      if (!ids.length) return;
      const { error } = await supabase.from("calificaciones").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateNotas();
      toast.success("Evaluación eliminada");
    },
    onError: (e) => toast.error(handleDbError(e)),
  });

  const alumnos = alumnosQ.data ?? [];
  const listo = !!cursoId && !!asigId && !alumnosQ.isLoading && alumnos.length > 0;
  const semestreSel =
    anioEscolar && (vistaSel === "s1" || vistaSel === "s2") ? anioEscolar[vistaSel] : null;
  const opcionesVista: { v: VistaCalificaciones; n?: number }[] = porPeriodo
    ? [
        { v: "s1", n: porPeriodo.s1.length },
        { v: "s2", n: porPeriodo.s2.length },
        { v: "anual" },
        ...(porPeriodo.fuera.length ? [{ v: "fuera" as const, n: porPeriodo.fuera.length }] : []),
      ]
    : [];

  return (
    <div className="min-w-0">
      {dialogo}
      <div className="flex items-start justify-between gap-3">
        <PageHeader title="Notas" subtitle="Escala chilena 1.0 — 7.0 con ponderación" />
        <Button
          onClick={() => setDialog({ mode: "new" })}
          disabled={!cursoId || !asigId}
          className="mt-2 shrink-0"
        >
          <Plus className="w-4 h-4 sm:mr-1" />
          <span className="hidden sm:inline">Nueva evaluación</span>
          <span className="sr-only sm:hidden">Nueva evaluación</span>
        </Button>
      </div>

      <div
        className={cn(
          "bg-surface border border-border rounded-2xl p-4 mb-4 grid grid-cols-1 gap-3 shadow-card",
          anios.length > 1 ? "sm:grid-cols-[1fr_1fr_auto]" : "sm:grid-cols-2",
        )}
      >
        <div className="space-y-1.5 min-w-0">
          <Label>Curso</Label>
          <Select value={cursoId} onValueChange={elegirCurso}>
            <SelectTrigger>
              <SelectValue placeholder="Selecciona curso" />
            </SelectTrigger>
            <SelectContent>
              {(cursos.data ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 min-w-0">
          <Label>Asignatura</Label>
          <Select value={asigId} onValueChange={elegirAsignatura}>
            <SelectTrigger>
              <SelectValue placeholder="Selecciona asignatura" />
            </SelectTrigger>
            <SelectContent>
              {(asigQ.data ?? []).map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {anios.length > 1 && anioSel && (
          <div className="space-y-1.5">
            <Label>Año</Label>
            <Select value={String(anioSel)} onValueChange={elegirAnio}>
              <SelectTrigger className="sm:w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {anios.map((a) => (
                  <SelectItem key={a} value={String(a)}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {!cursoId || !asigId ? (
        <EmptyState
          icon={NotebookPen}
          title="Elige curso y asignatura"
          description="Para ver y registrar notas."
        />
      ) : alumnosQ.isLoading ? (
        <Cargando texto="Cargando…" />
      ) : alumnos.length === 0 ? (
        <EmptyState
          icon={NotebookPen}
          title="Sin alumnos"
          description="Importa alumnos al curso primero."
        />
      ) : null}

      {listo && (
        <div className="space-y-3">
          {/* Selector de período */}
          {porPeriodo ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div
                role="tablist"
                aria-label="Período"
                className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-border bg-surface-2 p-1"
              >
                {opcionesVista.map(({ v, n }) => {
                  const activa = vistaSel === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      role="tab"
                      aria-selected={activa}
                      onClick={() => elegirVista(v)}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm",
                        activa
                          ? "bg-surface text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {NOMBRE_VISTA[v]}
                      {n !== undefined && (
                        <span
                          className={cn(
                            "ml-1.5 rounded-full px-1.5 text-[10px] font-bold",
                            activa ? "bg-primary/10 text-primary" : "bg-surface-3",
                          )}
                        >
                          {n}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {semestreSel && (
                <span className="text-xs text-muted-foreground">
                  {fechaCorta(semestreSel.inicio)} – {fechaCorta(semestreSel.fin)}
                </span>
              )}
              {vistaSel === "fuera" && (
                <span className="text-xs text-muted-foreground">
                  Evaluaciones con fecha fuera de los semestres de {anioSel}.
                </span>
              )}
            </div>
          ) : (
            !cfg.isLoading && (
              <div
                role="alert"
                className="flex gap-2 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs text-foreground"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                <div>
                  {semestres && !semestres.ok
                    ? semestres.motivo
                    : "No hay períodos académicos configurados."}{" "}
                  Mientras tanto se muestran todas las evaluaciones.{" "}
                  <Link to="/configuracion" className="font-semibold underline">
                    Ir a Configuración
                  </Link>
                </div>
              </div>
            )
          )}

          {vistaSel === "anual" && porPeriodo ? (
            <VistaAnual alumnos={alumnos} porPeriodo={porPeriodo} anio={anioSel} />
          ) : (
            <PlanillaPeriodo
              alumnos={alumnos}
              evaluaciones={evalsVista}
              visibles={visibles}
              rango={rango}
              onAnterior={() => setInicio(rango.inicio - columnas)}
              onSiguiente={() => setInicio(rango.inicio + columnas)}
              onEditar={(ev) => setDialog({ mode: "edit", evalKey: ev.key })}
              onEliminar={async (ev) => {
                if (
                  await confirmar({
                    titulo: `¿Eliminar la evaluación «${ev.descripcion}»?`,
                    descripcion: "Se eliminarán las notas registradas en esta evaluación.",
                    accion: "Eliminar",
                    peligro: true,
                  })
                )
                  delEval.mutate(ev);
              }}
              vacio={
                porPeriodo && vistaSel !== "fuera"
                  ? `Aún no hay evaluaciones en el ${NOMBRE_VISTA[vistaSel].toLowerCase()}. Crea una con “Nueva evaluación”.`
                  : "Aún no hay evaluaciones. Crea una con “Nueva evaluación”."
              }
            />
          )}
        </div>
      )}

      <EvaluacionDialog
        state={dialog}
        alumnos={alumnos}
        evaluacion={dialog?.mode === "edit" ? evalByKey[dialog.evalKey] : undefined}
        loading={saveEval.isPending}
        onClose={() => setDialog(null)}
        onSubmit={(payload) => saveEval.mutate(payload)}
        shortFecha={shortFecha}
      />
    </div>
  );
}

/** Identificación del estudiante: N° y nombre. En teléfonos, apellidos y nombres en dos líneas. */
function CeldaEstudiante({ alumno }: { alumno: Alumno }) {
  const nombre = nombreAlumno(alumno);
  return (
    <th scope="row" className="px-3 py-2 text-left font-medium" title={nombre}>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="w-5 shrink-0 text-right font-mono text-xs text-muted-foreground">
          {alumno.numero_lista ?? "—"}
        </span>
        <span className="min-w-0">
          <span className="hidden truncate sm:block">{nombre}</span>
          <span className="block truncate leading-tight sm:hidden">
            {alumno.apellidos?.trim() || "—"}
          </span>
          {alumno.nombres?.trim() && (
            <span className="block truncate text-xs font-normal leading-tight text-muted-foreground sm:hidden">
              {alumno.nombres.trim()}
            </span>
          )}
        </span>
      </div>
    </th>
  );
}

/** Planilla de un período: estudiante fijo a la izquierda y un grupo de evaluaciones a la vez. */
function PlanillaPeriodo({
  alumnos,
  evaluaciones,
  visibles,
  rango,
  onAnterior,
  onSiguiente,
  onEditar,
  onEliminar,
  vacio,
}: {
  alumnos: Alumno[];
  evaluaciones: Evaluacion[];
  visibles: Evaluacion[];
  rango: ReturnType<typeof rangoEvaluaciones>;
  onAnterior: () => void;
  onSiguiente: () => void;
  onEditar: (ev: Evaluacion) => void;
  onEliminar: (ev: Evaluacion) => void;
  vacio: string;
}) {
  const navegacion = evaluaciones.length > visibles.length;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
      {evaluaciones.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-xs font-semibold text-muted-foreground" aria-live="polite">
            {rango.etiqueta}
          </span>
          {navegacion && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={onAnterior}
                disabled={!rango.hayAnterior}
                aria-label="Evaluaciones anteriores"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline sm:ml-0.5">Anterior</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={onSiguiente}
                disabled={!rango.haySiguiente}
                aria-label="Evaluaciones siguientes"
              >
                <span className="hidden sm:inline sm:mr-0.5">Siguiente</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col className="w-[9.5rem] sm:w-[12rem] lg:w-[16rem]" />
          {visibles.map((ev) => (
            <col key={ev.key} />
          ))}
          <col className="w-[4rem] sm:w-[4.5rem]" />
        </colgroup>
        <thead className="bg-surface-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 text-left">
              Estudiante
            </th>
            {visibles.map((ev) => (
              <th
                key={ev.key}
                scope="col"
                className="px-1.5 py-2 text-center align-top font-normal normal-case"
              >
                <button
                  type="button"
                  onClick={() => onEditar(ev)}
                  className="block w-full truncate text-xs font-semibold text-foreground hover:underline"
                  title={`${ev.descripcion} — ${fechaCorta(ev.fecha)} · ponderación x${ev.ponderacion}`}
                >
                  {ev.descripcion}
                </button>
                <span className="block truncate font-mono text-[10px] text-muted-foreground">
                  <span className="hidden xl:inline">{fechaCorta(ev.fecha)}</span>
                  <span className="xl:hidden">{fechaCorta(ev.fecha).slice(0, 5)}</span>
                  {ev.ponderacion !== 1 ? ` · x${ev.ponderacion}` : ""}
                </span>
                <div className="mt-0.5 flex justify-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onEditar(ev)}
                    aria-label={`Editar evaluación ${ev.descripcion}`}
                    className="rounded p-1 text-muted-foreground hover:bg-surface-3 hover:text-primary"
                    title="Editar"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEliminar(ev)}
                    aria-label={`Eliminar evaluación ${ev.descripcion}`}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </th>
            ))}
            <th scope="col" className="px-2 py-2 text-right" title="Promedio ponderado del período">
              Prom.
            </th>
          </tr>
        </thead>
        <tbody>
          {alumnos.map((al) => {
            return (
              <tr key={al.id} className="border-t border-border">
                <CeldaEstudiante alumno={al} />
                {visibles.map((ev) => {
                  const n = ev.notas[al.id];
                  if (!n)
                    return (
                      <td key={ev.key} className="px-1.5 py-2 text-center text-muted-foreground">
                        —
                      </td>
                    );
                  const positive = Number(n.nota) >= 4;
                  return (
                    <td key={ev.key} className="px-1.5 py-2 text-center">
                      <span
                        className={`font-mono font-semibold ${positive ? "text-success" : "text-destructive"}`}
                      >
                        {Number(n.nota).toFixed(1)}
                      </span>
                    </td>
                  );
                })}
                <td className="px-2 py-2 text-right font-mono font-semibold">
                  {promedioPlanilla(evaluaciones, al.id)}
                </td>
              </tr>
            );
          })}
        </tbody>
        {evaluaciones.length === 0 && (
          <tfoot>
            <tr>
              <td colSpan={2} className="px-3 py-6 text-center text-muted-foreground text-xs">
                {vacio}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Resumen anual: promedios de ambos semestres y anual (reglas de Informes de notas). */
function VistaAnual({
  alumnos,
  porPeriodo,
  anio,
}: {
  alumnos: Alumno[];
  porPeriodo: EvaluacionesPorPeriodo<Evaluacion>;
  anio: number | null;
}) {
  const tarjetas = [
    { titulo: "Primer semestre", n: porPeriodo.s1.length },
    { titulo: "Segundo semestre", n: porPeriodo.s2.length },
    { titulo: `Total ${anio ?? "anual"}`, n: porPeriodo.s1.length + porPeriodo.s2.length },
  ];
  const colorNota = (x: number | null) =>
    x === null
      ? "text-muted-foreground"
      : Number(formatoPromedio(x)) >= 4
        ? "text-success"
        : "text-destructive";
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {tarjetas.map((t) => (
          <div
            key={t.titulo}
            className="rounded-2xl border border-border bg-surface p-3 shadow-card"
          >
            <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-[11px]">
              {t.titulo}
            </div>
            <div className="mt-1 font-mono text-xl font-bold sm:text-2xl">{t.n}</div>
            <div className="text-[11px] text-muted-foreground">
              {t.n === 1 ? "evaluación" : "evaluaciones"}
            </div>
          </div>
        ))}
      </div>
      {porPeriodo.fuera.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {porPeriodo.fuera.length === 1
            ? "1 evaluación tiene"
            : `${porPeriodo.fuera.length} evaluaciones tienen`}{" "}
          fecha fuera de los semestres y no entra en el resumen anual (revísalas en «Fuera de
          semestres»).
        </p>
      )}
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-[43%] sm:w-auto" />
            <col className="w-[19%] sm:w-[8.5rem]" />
            <col className="w-[19%] sm:w-[8.5rem]" />
            <col className="w-[19%] sm:w-[8.5rem]" />
          </colgroup>
          <thead className="bg-surface-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left">
                Estudiante
              </th>
              <th scope="col" className="px-2 py-2 text-center">
                <span className="hidden sm:inline">1er semestre</span>
                <span className="sm:hidden">S1</span>
              </th>
              <th scope="col" className="px-2 py-2 text-center">
                <span className="hidden sm:inline">2do semestre</span>
                <span className="sm:hidden">S2</span>
              </th>
              <th scope="col" className="px-2 py-2 text-center">
                Anual
              </th>
            </tr>
          </thead>
          <tbody>
            {alumnos.map((al) => {
              const r = resumenAnualAlumno(porPeriodo, al.id);
              return (
                <tr key={al.id} className="border-t border-border">
                  <CeldaEstudiante alumno={al} />
                  <td
                    className={cn("px-2 py-2 text-center font-mono font-semibold", colorNota(r.s1))}
                  >
                    {formatoPromedio(r.s1)}
                  </td>
                  <td
                    className={cn("px-2 py-2 text-center font-mono font-semibold", colorNota(r.s2))}
                  >
                    {formatoPromedio(r.s2)}
                  </td>
                  <td
                    className={cn("px-2 py-2 text-center font-mono font-bold", colorNota(r.anual))}
                  >
                    {formatoPromedio(r.anual)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Promedio semestral: promedio ponderado de las notas del semestre. Anual: promedio de ambos
        semestres (si falta uno, se usa el otro), igual que en Informes de notas.
      </p>
    </div>
  );
}

function EvaluacionDialog({
  state,
  alumnos,
  evaluacion,
  loading,
  onClose,
  onSubmit,
}: {
  state: DialogState | null;
  alumnos: Alumno[];
  evaluacion?: Evaluacion;
  loading: boolean;
  onClose: () => void;
  onSubmit: (p: {
    original?: Evaluacion;
    descripcion: string;
    fecha: string;
    ponderacion: number;
    notas: Record<string, number | null>;
  }) => void;
  shortFecha: (f: string) => string;
}) {
  const isEdit = state?.mode === "edit";
  const [descripcion, setDescripcion] = useState("");
  const [fecha, setFecha] = useState("");
  const [ponderacion, setPonderacion] = useState("1");
  const [notas, setNotas] = useState<Record<string, string>>({});

  // Reinicia el form al abrir
  useEffect(() => {
    if (!state) return;
    if (isEdit && evaluacion) {
      setDescripcion(evaluacion.descripcion);
      setFecha(evaluacion.fecha);
      setPonderacion(String(evaluacion.ponderacion));
      const initial: Record<string, string> = {};
      alumnos.forEach((a) => {
        const n = evaluacion.notas[a.id];
        initial[a.id] = n ? String(Number(n.nota)) : "";
      });
      setNotas(initial);
    } else {
      setDescripcion("");
      setFecha(new Date().toISOString().slice(0, 10));
      setPonderacion("1");
      const initial: Record<string, string> = {};
      alumnos.forEach((a) => {
        initial[a.id] = "";
      });
      setNotas(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, evaluacion?.key]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const desc = descripcion.trim();
    if (!desc) {
      toast.error("Describe la evaluación");
      return;
    }
    if (!fecha) {
      toast.error("Fecha requerida");
      return;
    }
    const pond = Number(String(ponderacion).replace(",", "."));
    if (!Number.isFinite(pond) || pond <= 0) {
      toast.error("Ponderación inválida");
      return;
    }

    const parsed: Record<string, number | null> = {};
    for (const a of alumnos) {
      const raw = (notas[a.id] ?? "").trim().replace(",", ".");
      if (!raw) {
        parsed[a.id] = null;
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 1 || n > 7) {
        toast.error(`Nota inválida para ${a.apellidos}, ${a.nombres}`);
        return;
      }
      parsed[a.id] = Math.round(n * 10) / 10;
    }

    onSubmit({
      original: isEdit ? evaluacion : undefined,
      descripcion: desc,
      fecha,
      ponderacion: pond,
      notas: parsed,
    });
  };

  return (
    <Dialog open={!!state} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar evaluación" : "Nueva evaluación"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Descripción *</Label>
              <Input
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Prueba unidad 1"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label>Fecha</Label>
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Ponderación (peso)</Label>
              <Input
                type="number"
                step="0.1"
                min="0.1"
                value={ponderacion}
                onChange={(e) => setPonderacion(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Notas (1.0 a 7.0) — deja vacío para eliminar</Label>
            <div className="max-h-[320px] overflow-y-auto border border-border rounded-lg divide-y divide-border">
              {alumnos.map((a) => (
                <div key={a.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="text-xs text-muted-foreground w-6">{a.numero_lista ?? "—"}</span>
                  <span className="flex-1 text-sm">
                    {a.apellidos}, {a.nombres}
                  </span>
                  <Input
                    type="number"
                    step="0.1"
                    min="1"
                    max="7"
                    inputMode="decimal"
                    className="w-20 h-8 text-right font-mono"
                    value={notas[a.id] ?? ""}
                    onChange={(e) => setNotas((p) => ({ ...p, [a.id]: e.target.value }))}
                    placeholder="—"
                  />
                </div>
              ))}
              {alumnos.length === 0 && (
                <div className="px-3 py-4 text-xs text-muted-foreground text-center">
                  Sin alumnos
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
