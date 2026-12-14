import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  ClipboardList,
  BookOpen,
  TrendingUp,
  Sparkles,
  AlertTriangle,
  GraduationCap,
  BarChart3,
  ShieldCheck,
  ScrollText,
  CheckCircle2,
  Clock,
  Award,
  FileWarning,
  CalendarRange,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { useUserRoles } from "@/lib/use-role";
import { useColegioConfig, DEFAULT_CONFIG } from "@/lib/use-colegio-config";
import { puedeVerRuta } from "@/lib/navegacion";
import type { ModuleId } from "@/lib/roles";
import {
  fetchIndicadoresMatricula,
  fetchResumenColegio,
  mensajeErrorIndicadores,
  puedeVerIndicadoresGestionAcademica,
} from "@/lib/indicadores";
import { Button } from "@/components/ui/button";
import { Cargando, QuickAction, SectionHeader, StatCard, type Tono } from "@/components/institucional";

const fmtNum = (n: number) => new Intl.NumberFormat("es-CL").format(n);
const fmtPct = (n: number) =>
  `${new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 }).format(n)} %`;
const fmtNota = (n: number) => n.toFixed(2).replace(".", ",");

function tonoAsistencia(pct: number, min: number, critico: number): Tono {
  if (pct >= min) return "exito";
  if (pct >= critico) return "advertencia";
  return "peligro";
}

const umbral = (v: number, min: number): Tono => (v >= min ? "exito" : "advertencia");

export const Route = createFileRoute("/direccion")({
  head: () => ({ meta: [{ title: "Dirección — Panel ejecutivo" }] }),
  component: DireccionPanel,
});

function DireccionPanel() {
  const { profile } = useAuth();
  const { data: roles = [], isLoading: rolesLoading } = useUserRoles();
  const { data: cfg = DEFAULT_CONFIG } = useColegioConfig();
  const colegioId = profile?.colegio_id;
  const autorizado = puedeVerIndicadoresGestionAcademica(roles);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["direccion-dashboard-v2", colegioId],
    enabled: !!colegioId && !rolesLoading && autorizado,
    staleTime: 30_000,
    queryFn: async () => {
      const [resumen, matricula] = await Promise.all([
        fetchResumenColegio(colegioId!),
        fetchIndicadoresMatricula(colegioId!),
      ]);
      return { resumen, matricula };
    },
  });

  const r = data?.resumen ?? null;
  const mat = data?.matricula ?? null;
  const minAsis = cfg.asistencia_min_pct;
  const critAsis = cfg.riesgo_critico_pct;

  return (
    <div>
      <PageHeader
        title="Dirección"
        subtitle="Panel ejecutivo institucional — ventanas exactas de 30 días (horario Chile)"
      />

      {rolesLoading || (autorizado && isLoading) ? (
        <Cargando texto="Cargando indicadores institucionales…" />
      ) : !autorizado ? (
        <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground shadow-card">
          Acceso restringido: el panel ejecutivo de Dirección está disponible solo para roles directivos y de gestión.
        </div>
      ) : isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm shadow-card">
          <div className="flex items-center gap-2.5 text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{mensajeErrorIndicadores(error)}</span>
          </div>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : !r ? (
        <div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted-foreground shadow-card">
          Aún no hay indicadores institucionales disponibles para este colegio.
        </div>
      ) : (
        <>
          {/* Bloque 1: Matrícula y Asistencia diferenciada */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              icon={Users}
              label="Matrícula activa"
              value={fmtNum(r.alumnos_activos)}
              description={
                r.alumnos_retirados > 0
                  ? `${fmtNum(r.alumnos_retirados)} retirado(s) · ${fmtNum(r.alumnos_total)} totales`
                  : "Estudiantes vigentes del colegio"
              }
              tono="primario"
              to="/estudiantes"
            />
            <StatCard
              icon={ClipboardList}
              label="Asistencia efectiva (30d)"
              value={r.asist_30d_pct_efectiva !== null ? fmtPct(r.asist_30d_pct_efectiva) : null}
              vacio="Sin registros en 30 días"
              description={
                r.asist_30d_total > 0
                  ? `Presentes + atrasados (${fmtNum(r.asist_30d_total)} reg.${r.asist_30d_huerfanas > 0 ? `, incluye ${fmtNum(r.asist_30d_huerfanas)} hist. sin ficha` : ""})`
                  : "Presentes + atrasados sobre el total"
              }
              tono={
                r.asist_30d_pct_efectiva !== null
                  ? tonoAsistencia(r.asist_30d_pct_efectiva, minAsis, critAsis)
                  : "primario"
              }
              interpretacion={
                r.asist_30d_pct_efectiva !== null
                  ? r.asist_30d_pct_efectiva >= minAsis
                    ? `Sobre la referencia del ${minAsis} %`
                    : `Bajo la referencia del ${minAsis} %`
                  : undefined
              }
              to="/asistencia"
            />
            <StatCard
              icon={CheckCircle2}
              label="Asistencia puntual (30d)"
              value={r.asist_30d_pct_puntual !== null ? fmtPct(r.asist_30d_pct_puntual) : null}
              vacio="Sin registros en 30 días"
              description={
                r.asist_30d_total > 0
                  ? `Solo presentes: ${fmtNum(r.asist_30d_presentes)} de ${fmtNum(r.asist_30d_total)} registros`
                  : "Excluye atrasos del numerador"
              }
              tono={
                r.asist_30d_pct_puntual !== null
                  ? tonoAsistencia(r.asist_30d_pct_puntual, minAsis, critAsis)
                  : "primario"
              }
              to="/asistencia"
            />
            <StatCard
              icon={Clock}
              label="Atrasos (30 días)"
              value={fmtNum(r.asist_30d_atrasados + r.atrasos_30d)}
              description={`Asistencia: ${fmtNum(r.asist_30d_atrasados)} · Portería: ${fmtNum(r.atrasos_30d)} · Retiros: ${fmtNum(r.retiros_30d)}`}
              tono={r.asist_30d_atrasados + r.atrasos_30d > 0 ? "advertencia" : "exito"}
              to="/inspectoria/atrasos"
            />
          </div>

          {/* Bloque 2: Rendimiento diferenciado y seguimiento académico */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            <StatCard
              icon={GraduationCap}
              label="Promedio de calificaciones"
              value={r.promedio_calificaciones !== null ? fmtNota(r.promedio_calificaciones) : null}
              vacio="Sin calificaciones"
              description={`Promedio directo sobre ${fmtNum(r.calif_total)} notas registradas (escala 1,0 a 7,0)`}
              tono="primario"
              to="/academico"
            />
            <StatCard
              icon={Award}
              label="Promedio por estudiante"
              value={r.promedio_por_estudiante !== null ? fmtNota(r.promedio_por_estudiante) : null}
              vacio="Sin calificaciones"
              description={`Promedio de promedios individuales (${fmtNum(r.estudiantes_con_notas)} estudiantes)`}
              tono="info"
              to="/academico"
            />
            <StatCard
              icon={FileWarning}
              label="Evaluaciones insuficientes"
              value={r.calif_total > 0 ? fmtNum(r.evaluaciones_insuficientes_total) : null}
              vacio="Sin calificaciones"
              description={
                r.calif_total > 0
                  ? `Calificaciones bajo 4,0 (${((r.evaluaciones_insuficientes_total / r.calif_total) * 100).toFixed(1)} % del total)`
                  : "Indicador de calificaciones bajo 4,0"
              }
              tono={r.evaluaciones_insuficientes_total > 0 ? "advertencia" : "exito"}
              to="/academico"
            />
            <StatCard
              icon={BookOpen}
              label="Cobertura libro (30d)"
              value={r.cobertura_libro_30d_pct !== null ? fmtPct(r.cobertura_libro_30d_pct) : null}
              vacio="Sin registros en 30 días"
              description={`${fmtNum(r.libro_30d_objetivo_logrado)} de ${fmtNum(r.libro_30d_total)} clases con objetivo logrado`}
              tono={
                r.cobertura_libro_30d_pct !== null
                  ? umbral(r.cobertura_libro_30d_pct, 70)
                  : "primario"
              }
              to="/libro-clases"
            />
            <StatCard
              icon={TrendingUp}
              label="Cumplimiento docente (30d)"
              value={
                r.cumplimiento_docente_30d_pct !== null
                  ? fmtPct(r.cumplimiento_docente_30d_pct)
                  : null
              }
              vacio="Sin docentes"
              description={`${fmtNum(r.docentes_con_libro_30d)} de ${fmtNum(r.docentes_total)} docentes con registro en libro`}
              tono={
                r.cumplimiento_docente_30d_pct !== null
                  ? umbral(r.cumplimiento_docente_30d_pct, 80)
                  : "primario"
              }
              to="/estadisticas"
            />
            <StatCard
              icon={mat !== null ? ClipboardList : Sparkles}
              label={mat !== null ? "Matrículas pendientes" : "Bloques PIE"}
              value={mat !== null ? fmtNum(mat.pendientes) : fmtNum(r.pie_bloques_total)}
              description={
                mat !== null
                  ? `${fmtNum(mat.total_postulaciones)} postulaciones · ${fmtNum(mat.aprobadas)} aprobadas · ${fmtNum(mat.con_pie)} PIE`
                  : "Bloques configurados en plan PIE"
              }
              tono={mat !== null ? (mat.pendientes > 0 ? "advertencia" : "exito") : "info"}
              to={mat !== null ? "/matricula" : "/pie"}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
              <SectionHeader
                title="Estado operativo e indicadores"
                icon={AlertTriangle}
                description="Referencia directa desde las vistas institucionales"
              />
              <div className="space-y-2">
                {r.asist_30d_pct_efectiva !== null && r.asist_30d_pct_efectiva < minAsis && (
                  <Alert
                    text={`Asistencia efectiva (30d) bajo la referencia del ${minAsis} % (${fmtPct(r.asist_30d_pct_efectiva)})`}
                  />
                )}
                {r.cobertura_libro_30d_pct !== null && r.cobertura_libro_30d_pct < 70 && (
                  <Alert
                    text={`Cobertura del libro de clases bajo el 70 % (${fmtPct(r.cobertura_libro_30d_pct)})`}
                  />
                )}
                {r.cumplimiento_docente_30d_pct !== null && r.cumplimiento_docente_30d_pct < 80 && (
                  <Alert
                    text={`Cumplimiento docente en libro (30d): ${fmtPct(r.cumplimiento_docente_30d_pct)} (${fmtNum(r.docentes_con_libro_30d)}/${fmtNum(r.docentes_total)})`}
                  />
                )}
                {r.docentes_sin_planificacion > 0 && (
                  <Alert
                    text={`${fmtNum(r.docentes_sin_planificacion)} docente(s) sin planificación registrada`}
                  />
                )}
                {r.slots_sin_docente > 0 && (
                  <Alert
                    text={`${fmtNum(r.slots_sin_docente)} bloque(s) de horario sin docente asignado`}
                  />
                )}
                {r.asist_huerfanas_total > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted-foreground">
                    <CalendarRange className="h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Se conservan {fmtNum(r.asist_huerfanas_total)} registros históricos de asistencia sin ficha vigente
                      {r.asist_30d_validos_pct_efectiva !== null
                        ? ` (referencia 30d solo alumnos vigentes: ${fmtPct(r.asist_30d_validos_pct_efectiva)}).`
                        : "."}
                    </span>
                  </div>
                )}
                {(r.asist_30d_pct_efectiva === null || r.asist_30d_pct_efectiva >= minAsis) &&
                  (r.cobertura_libro_30d_pct === null || r.cobertura_libro_30d_pct >= 70) &&
                  (r.cumplimiento_docente_30d_pct === null || r.cumplimiento_docente_30d_pct >= 80) &&
                  r.docentes_sin_planificacion === 0 &&
                  r.slots_sin_docente === 0 && (
                    <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-xs font-medium text-success">
                      <CheckCircle2 className="h-4 w-4 shrink-0" /> Sin desvíos sobre los umbrales operativos en el período.
                    </div>
                  )}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center text-xs">
                <div className="rounded-xl bg-surface-2 p-2.5">
                  <div className="font-bold text-foreground">
                    {fmtNum(r.docentes_con_cuenta)} / {fmtNum(r.docentes_total)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Docentes con cuenta</div>
                </div>
                <div className="rounded-xl bg-surface-2 p-2.5">
                  <div className="font-bold text-foreground">
                    {fmtNum(r.anotaciones_30d_positivas)} / {fmtNum(r.anotaciones_30d_negativas)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Anot. + / − (30d)</div>
                </div>
                <div className="rounded-xl bg-surface-2 p-2.5">
                  <div className="font-bold text-foreground">{fmtNum(r.publicaciones_activas)}</div>
                  <div className="text-[11px] text-muted-foreground">Comunicados activos</div>
                </div>
              </div>
            </div>

            <div>
              <SectionHeader title="Accesos rápidos" description="Módulos habilitados para tu rol" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ACCESOS.filter((a) => puedeVerRuta(roles, a.modulo, a.to)).map((a) => (
                  <QuickAction key={a.to} icon={a.icon} label={a.label} to={a.to} />
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const ACCESOS: { icon: typeof Users; label: string; to: string; modulo: ModuleId }[] = [
  { icon: GraduationCap, label: "Resumen académico", to: "/academico", modulo: "academico" },
  { icon: ShieldCheck, label: "Panel de inspectoría", to: "/inspectoria", modulo: "inspectoria" },
  { icon: BookOpen, label: "Cobertura curricular", to: "/curriculum/cobertura", modulo: "curriculum" },
  { icon: BarChart3, label: "Estadísticas", to: "/estadisticas", modulo: "analitica" },
  { icon: Users, label: "Docentes", to: "/docentes", modulo: "academico" },
  { icon: ScrollText, label: "Auditoría", to: "/admin/auditoria", modulo: "admin" },
];

function Alert({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs font-medium text-warning">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      {text}
    </div>
  );
}
