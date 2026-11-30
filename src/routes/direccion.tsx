import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Users, ClipboardList, BookOpen, TrendingUp, Sparkles, AlertTriangle, GraduationCap,
  BarChart3, ShieldCheck, ScrollText, CheckCircle2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { useUserRoles } from "@/lib/use-role";
import { puedeVerRuta } from "@/lib/navegacion";
import type { ModuleId } from "@/lib/roles";
import { Cargando, QuickAction, SectionHeader, StatCard, type Tono } from "@/components/institucional";

/** Tono según el umbral que ya usaban las alertas de este panel. */
const umbral = (v: number, min: number): Tono => (v >= min ? "exito" : "advertencia");

export const Route = createFileRoute("/direccion")({
  head: () => ({ meta: [{ title: "Dirección — Panel ejecutivo" }] }),
  component: DireccionPanel,
});

function DireccionPanel() {
  const { profile } = useAuth();
  const { data: roles = [] } = useUserRoles();
  const colegioId = profile?.colegio_id;

  const sinceISO = useMemo(() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["direccion-dashboard", colegioId, sinceISO], enabled: !!colegioId,
    queryFn: async () => {
      const [alumnos, asis, libro, planif, calif, pie, docentes, cursos] = await Promise.all([
        supabase.from("alumnos").select("id,retirado_en").eq("colegio_id", colegioId!),
        supabase.from("asistencias").select("estado,fecha").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("libro_clases").select("objetivo_logrado,docente_id,fecha,curso_id").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("planificaciones").select("id,docente_id").eq("colegio_id", colegioId!),
        supabase.from("calificaciones").select("nota").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("pie_plan").select("id").eq("colegio_id", colegioId!),
        supabase.from("docentes").select("id,nombre").eq("colegio_id", colegioId!),
        supabase.from("cursos").select("id").eq("colegio_id", colegioId!),
      ]);
      return {
        alumnos: alumnos.data ?? [], asis: asis.data ?? [], libro: libro.data ?? [],
        planif: planif.data ?? [], calif: calif.data ?? [], pie: pie.data ?? [],
        docentes: docentes.data ?? [], cursos: cursos.data ?? [],
      };
    },
  });

  const k = useMemo(() => {
    if (!data) return null;
    const matricula = data.alumnos.filter((a) => !a.retirado_en).length;
    const t = data.asis.length, p = data.asis.filter((r) => r.estado === "presente").length;
    const asisPct = t ? Math.round((p / t) * 100) : 0;
    const cob = data.libro.length ? Math.round((data.libro.filter((l) => l.objetivo_logrado).length / data.libro.length) * 100) : 0;
    const docConRegistro = new Set(data.libro.map((l) => l.docente_id).filter(Boolean));
    const cumplDocente = data.docentes.length ? Math.round((docConRegistro.size / data.docentes.length) * 100) : 0;
    const docSinPlan = data.docentes.filter((d) => !data.planif.some((p) => p.docente_id === d.id));
    const prom = data.calif.length ? (data.calif.reduce((s, c) => s + Number(c.nota), 0) / data.calif.length).toFixed(1) : "—";
    return { matricula, asisPct, cob, cumplDocente, docSinPlan, prom, pieN: data.pie.length };
  }, [data]);

  return (
    <div>
      <PageHeader title="Dirección" subtitle="Panel ejecutivo — últimos 30 días" />

      {isLoading || !k ? (
        <Cargando texto="Cargando…" />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            <StatCard icon={Users} label="Matrícula activa" value={k.matricula} description="Estudiantes vigentes del colegio" tono="primario" />
            <StatCard icon={ClipboardList} label="Asistencia (30 días)" value={`${k.asisPct} %`} description="Presentes sobre registros del período"
              tono={umbral(k.asisPct, 90)} interpretacion={k.asisPct >= 90 ? "Sobre el 90 % esperado" : "Bajo el 90 % esperado"} />
            <StatCard icon={BookOpen} label="Cobertura curricular" value={`${k.cob} %`} description="Clases con objetivo logrado"
              tono={umbral(k.cob, 70)} interpretacion={k.cob >= 70 ? "Cobertura adecuada" : "Cobertura bajo el 70 %"} />
            <StatCard icon={GraduationCap} label="Promedio general" value={String(k.prom)} description="Escala 1,0 a 7,0" tono="primario" />
            <StatCard icon={TrendingUp} label="Cumplimiento docente" value={`${k.cumplDocente} %`} description="Registros del libro de clases"
              tono={umbral(k.cumplDocente, 80)} interpretacion={k.cumplDocente >= 80 ? "Sobre el 80 % esperado" : "Bajo el 80 % esperado"} />
            <StatCard icon={Sparkles} label="Plan PIE" value={k.pieN} description="Estudiantes con plan de apoyo" tono="info" />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
              <SectionHeader title="Alertas institucionales" icon={AlertTriangle} description="Según los umbrales de este panel" />
              <div className="space-y-2">
                {k.asisPct < 90 && <Alert text={`Asistencia por debajo del 90 % (${k.asisPct} %)`} />}
                {k.cob < 70 && <Alert text={`Cobertura curricular baja (${k.cob} %)`} />}
                {k.cumplDocente < 80 && <Alert text={`Cumplimiento docente bajo (${k.cumplDocente} %)`} />}
                {k.docSinPlan.length > 0 && <Alert text={`${k.docSinPlan.length} docente(s) sin planificación registrada`} />}
                {k.asisPct >= 90 && k.cob >= 70 && k.cumplDocente >= 80 && k.docSinPlan.length === 0 && (
                  <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-xs font-medium text-success">
                    <CheckCircle2 className="h-4 w-4 shrink-0" /> Sin alertas críticas en el período.
                  </div>
                )}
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
  return <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs font-medium text-warning"><AlertTriangle className="h-4 w-4 shrink-0" />{text}</div>;
}
