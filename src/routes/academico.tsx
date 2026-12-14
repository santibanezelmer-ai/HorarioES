import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  NotebookPen,
  Info,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { ExportMenu } from "@/components/ExportMenu";
import { Button } from "@/components/ui/button";
import { Cargando, StatCard, type Tono } from "@/components/institucional";
import {
  agregarAsignaturasPorRango,
  agregarCursosPorRango,
  fetchAsignaturaDiario,
  fetchCursoDiario,
  fetchRendimientoEstudiante,
  mensajeErrorIndicadores,
  puedeVerIndicadoresGestionAcademica,
  rangoFechasExacto,
  type CursoBase,
} from "@/lib/indicadores";
import type { LucideIcon } from "lucide-react";

export const Route = createFileRoute("/academico")({
  head: () => ({ meta: [{ title: "Resumen académico — HorarioES" }] }),
  component: AcademicoPage,
});

type Rango = 7 | 30 | 90;

function AcademicoPage() {
  const { profile } = useAuth();
  const { data: roles = [], isLoading: rolesLoading } = useUserRoles();
  const colegioId = profile?.colegio_id;
  const autorizado = puedeVerIndicadoresGestionAcademica(roles);
  const [rango, setRango] = useState<Rango>(30);

  const ventana = useMemo(() => rangoFechasExacto(rango), [rango]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["academico-v2", colegioId, ventana.desde, ventana.hasta],
    enabled: !!colegioId && !rolesLoading && autorizado,
    staleTime: 30_000,
    queryFn: async () => {
      const [cursosRes, diarias, estudiantes, asignaturas] = await Promise.all([
        supabase
          .from("cursos")
          .select("id, nombre, nivel")
          .eq("colegio_id", colegioId!)
          .order("nombre"),
        fetchCursoDiario(colegioId!, ventana.desde, ventana.hasta),
        fetchRendimientoEstudiante(colegioId!, ventana.desde, ventana.hasta),
        fetchAsignaturaDiario(colegioId!, ventana.desde, ventana.hasta),
      ]);
      if (cursosRes.error) throw cursosRes.error;
      return {
        cursos: (cursosRes.data ?? []) as CursoBase[],
        diarias,
        estudiantes,
        asignaturas,
      };
    },
  });

  const stats = useMemo(() => {
    if (!data) return null;
    const cursosResumen = agregarCursosPorRango(data.cursos, data.diarias, data.estudiantes);
    const porAsig = agregarAsignaturasPorRango(data.asignaturas);
    return { ...cursosResumen, porAsig };
  }, [data]);

  const exportRows = useMemo(() => {
    if (!stats) return [];
    return stats.porCurso.map((r) => ({
      Curso: r.curso.nombre,
      Nivel: r.curso.nivel,
      "% Asistencia efectiva": r.asistencia.pctEfectiva ?? "",
      "% Asistencia puntual": r.asistencia.pctPuntual ?? "",
      Presentes: r.asistencia.presentes,
      Atrasados: r.asistencia.atrasados,
      Ausentes: r.asistencia.ausentes,
      "Atrasos portería": r.atrasosPorteria,
      "Prom. calificaciones": r.promedioCalificaciones ?? "",
      "Prom. por estudiante": r.promedioPorEstudiante ?? "",
      Calificaciones: r.califCount,
      "Evaluaciones < 4,0": r.evaluacionesInsuficientes,
      "Registros libro": r.libroRegistros,
    }));
  }, [stats]);

  return (
    <div className="mx-auto max-w-[1400px] p-6">
      <PageHeader
        title="Resumen académico"
        subtitle={`Del ${ventana.desde} al ${ventana.hasta} (${rango} días exactos, excluye fechas futuras)`}
        actions={
          autorizado ? (
            <div className="flex items-center gap-2">
              <ExportMenu
                rows={exportRows}
                filename={`academico-${rango}d-${ventana.hasta}`}
                title="Resumen académico"
              />
              <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
                {([7, 30, 90] as Rango[]).map((r) => (
                  <button
                    key={r}
                    onClick={() => setRango(r)}
                    className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                      rango === r
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r} días
                  </button>
                ))}
              </div>
            </div>
          ) : undefined
        }
      />

      {(rolesLoading || (autorizado && isLoading)) && <Cargando texto="Cargando resumen académico…" />}

      {!rolesLoading && !autorizado && (
        <EmptyState
          icon={ClipboardList}
          title="Acceso restringido"
          description="El resumen académico agregado está disponible solo para Dirección, UTP y Administración."
        />
      )}

      {autorizado && isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm shadow-card">
          <div className="flex items-center gap-2.5 text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{mensajeErrorIndicadores(error)}</span>
          </div>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      )}

      {autorizado && !isLoading && !isError && stats && (
        <>
          {/* KPIs globales diferenciados */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            <KpiCard
              icon={ClipboardList}
              label="Asistencia efectiva"
              value={
                stats.globalAsistencia.pctEfectiva !== null
                  ? `${stats.globalAsistencia.pctEfectiva.toFixed(1)} %`
                  : "—"
              }
              hint={`Presentes + atrasados (${stats.globalAsistencia.presentes + stats.globalAsistencia.atrasados} de ${stats.globalAsistencia.total})`}
              tone={
                stats.globalAsistencia.pctEfectiva !== null
                  ? stats.globalAsistencia.pctEfectiva >= 90
                    ? "ok"
                    : stats.globalAsistencia.pctEfectiva >= 80
                      ? "warn"
                      : "bad"
                  : "neutral"
              }
            />
            <KpiCard
              icon={CheckCircle2}
              label="Asistencia puntual"
              value={
                stats.globalAsistencia.pctPuntual !== null
                  ? `${stats.globalAsistencia.pctPuntual.toFixed(1)} %`
                  : "—"
              }
              hint={`Solo presentes (${stats.globalAsistencia.presentes}) · Atrasos: ${stats.globalAsistencia.atrasados} lista / ${stats.globalAtrasosPorteria} portería`}
              tone={
                stats.globalAsistencia.pctPuntual !== null
                  ? stats.globalAsistencia.pctPuntual >= 90
                    ? "ok"
                    : stats.globalAsistencia.pctPuntual >= 80
                      ? "warn"
                      : "bad"
                  : "neutral"
              }
            />
            <KpiCard
              icon={NotebookPen}
              label="Promedio calificaciones"
              value={
                stats.globalRendimiento.promedioCalificaciones !== null
                  ? stats.globalRendimiento.promedioCalificaciones.toFixed(2)
                  : "—"
              }
              hint={`Sobre ${stats.globalRendimiento.califTotal} notas registradas en el rango`}
              tone={
                stats.globalRendimiento.promedioCalificaciones !== null
                  ? stats.globalRendimiento.promedioCalificaciones >= 5.5
                    ? "ok"
                    : stats.globalRendimiento.promedioCalificaciones >= 4.0
                      ? "warn"
                      : "bad"
                  : "neutral"
              }
            />
            <KpiCard
              icon={Award}
              label="Promedio por estudiante"
              value={
                stats.globalRendimiento.promedioPorEstudiante !== null
                  ? stats.globalRendimiento.promedioPorEstudiante.toFixed(2)
                  : "—"
              }
              hint={`Promedio de promedios individuales (${stats.globalRendimiento.estudiantesConNotas} estudiantes)`}
              tone={
                stats.globalRendimiento.promedioPorEstudiante !== null
                  ? stats.globalRendimiento.promedioPorEstudiante >= 5.5
                    ? "ok"
                    : stats.globalRendimiento.promedioPorEstudiante >= 4.0
                      ? "warn"
                      : "bad"
                  : "neutral"
              }
            />
            <KpiCard
              icon={FileWarning}
              label="Evaluaciones insuficientes"
              value={
                stats.globalRendimiento.califTotal > 0
                  ? String(stats.globalRendimiento.evaluacionesInsuficientes)
                  : "—"
              }
              hint="Calificaciones bajo 4,0 en el rango"
              tone={stats.globalRendimiento.evaluacionesInsuficientes > 0 ? "warn" : "neutral"}
            />
            <KpiCard
              icon={BookOpen}
              label="Registros libro"
              value={String(stats.totalLibro)}
              hint="Clases registradas en el rango"
              tone="neutral"
            />
          </div>

          {stats.globalAsistencia.huerfanas > 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-4 py-2.5 text-xs text-muted-foreground">
              <Info className="h-4 w-4 shrink-0 text-primary" />
              <span>
                El rango incluye {stats.globalAsistencia.huerfanas} registro(s) histórico(s) de asistencia sin ficha de alumno vigente, conservados intactos en el cálculo.
              </span>
            </div>
          )}

          {/* Por curso */}
          <div className="mb-6 overflow-hidden rounded-lg border bg-card">
            <div className="border-b bg-surface-2 px-4 py-3">
              <h3 className="text-sm font-semibold">Por curso</h3>
            </div>
            {stats.porCurso.length === 0 ? (
              <EmptyState
                icon={ClipboardList}
                title="Sin cursos"
                description="Aún no hay cursos creados."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Curso</th>
                      <th className="px-3 py-2 text-right font-medium">% Efectiva</th>
                      <th className="px-3 py-2 text-right font-medium">% Puntual</th>
                      <th className="px-3 py-2 text-right font-medium">Pres.</th>
                      <th className="px-3 py-2 text-right font-medium">Atras.</th>
                      <th className="px-3 py-2 text-right font-medium">Aus.</th>
                      <th className="px-3 py-2 text-right font-medium">Prom. notas</th>
                      <th className="px-3 py-2 text-right font-medium">Prom. est.</th>
                      <th className="px-3 py-2 text-right font-medium">Eval. &lt; 4,0</th>
                      <th className="px-3 py-2 text-right font-medium">Libro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.porCurso.map((r) => (
                      <tr key={r.curso.id} className="border-t hover:bg-surface-2/40">
                        <td className="px-4 py-2">
                          <div className="font-medium">{r.curso.nombre}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {r.curso.nivel}
                            {r.asistencia.huerfanas > 0
                              ? ` · ${r.asistencia.huerfanas} hist. sin ficha`
                              : ""}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.asistencia.pctEfectiva !== null ? (
                            <span className={asisColor(r.asistencia.pctEfectiva)}>
                              {r.asistencia.pctEfectiva.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.asistencia.pctPuntual !== null ? (
                            <span className={asisColor(r.asistencia.pctPuntual)}>
                              {r.asistencia.pctPuntual.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.asistencia.presentes}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.asistencia.atrasados}
                          {r.atrasosPorteria > 0 && (
                            <span className="ml-1 text-[11px] text-muted-foreground">
                              (+{r.atrasosPorteria} p.)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.asistencia.ausentes}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.promedioCalificaciones !== null ? (
                            <span className={notaColor(r.promedioCalificaciones)}>
                              {r.promedioCalificaciones.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.promedioPorEstudiante !== null ? (
                            <span className={notaColor(r.promedioPorEstudiante)}>
                              {r.promedioPorEstudiante.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {r.califCount > 0 ? r.evaluacionesInsuficientes : "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {r.libroRegistros}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Por asignatura */}
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b bg-surface-2 px-4 py-3">
              <h3 className="text-sm font-semibold">Promedios por asignatura</h3>
            </div>
            {stats.porAsig.length === 0 ? (
              <EmptyState
                icon={NotebookPen}
                title="Sin calificaciones"
                description="No hay notas registradas dentro del rango seleccionado."
              />
            ) : (
              <div className="divide-y">
                {stats.porAsig.map((a) => (
                  <div key={a.asignatura_id} className="flex items-center gap-3 px-4 py-2.5">
                    <div
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ background: a.color }}
                    />
                    <div className="flex-1 text-sm font-medium">{a.nombre}</div>
                    <div className="text-xs text-muted-foreground">
                      {a.califCount} notas
                      {a.evaluacionesInsuficientes > 0
                        ? ` · ${a.evaluacionesInsuficientes} < 4,0`
                        : ""}
                    </div>
                    <div
                      className={`w-14 text-right text-sm font-semibold tabular-nums ${notaColor(a.promedioCalificaciones)}`}
                    >
                      {a.promedioCalificaciones.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Adaptador: misma API local, presentación institucional (StatCard). */
function KpiCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone: "ok" | "warn" | "bad" | "neutral";
}) {
  const tono: Tono =
    tone === "ok"
      ? "exito"
      : tone === "warn"
        ? "advertencia"
        : tone === "bad"
          ? "peligro"
          : "primario";
  return (
    <StatCard
      icon={icon}
      label={label}
      value={value === "—" ? null : value}
      vacio="Sin datos"
      description={hint}
      tono={tono}
    />
  );
}

function asisColor(p: number) {
  if (p >= 90) return "text-success font-semibold";
  if (p >= 80) return "text-warning font-semibold";
  return "text-destructive font-semibold";
}

function notaColor(n: number) {
  if (n >= 5.5) return "text-success";
  if (n >= 4.0) return "text-warning";
  return "text-destructive";
}
