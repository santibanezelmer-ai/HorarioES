import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Clock, ShieldCheck, AlertTriangle, TrendingDown, LogOut, CalendarCheck, CalendarRange, CheckCircle2, DoorOpen, FileWarning } from "lucide-react";
import { Cargando, StatCard, TONO_ICONO, type Tono } from "@/components/institucional";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";

export const Route = createFileRoute("/inspectoria/")({
  head: () => ({ meta: [{ title: "Inspectoría — Panel" }] }),
  component: InspectoriaPanel,
});

function InspectoriaPanel() {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const [days, setDays] = useState(30);
  const [minPct, setMinPct] = useState(85);

  const sinceISO = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  }, [days]);

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = useMemo(() => { const d = new Date(); d.setDate(d.getDate() - 7); return d.toISOString().slice(0, 10); }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["inspectoria-dashboard", colegioId, sinceISO],
    enabled: !!colegioId,
    queryFn: async () => {
      const [asis, atr, ret, anots, alumnos, cursos] = await Promise.all([
        supabase.from("asistencias").select("alumno_id,curso_id,estado,fecha").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("atrasos").select("alumno_id,curso_id,fecha,justificado").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("retiros").select("alumno_id,curso_id,fecha").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("anotaciones").select("alumno_id,tipo,fecha").eq("colegio_id", colegioId!).gte("fecha", sinceISO),
        supabase.from("alumnos").select("id,nombres,apellidos,curso_id,retirado_en").eq("colegio_id", colegioId!),
        supabase.from("cursos").select("id,nombre,nivel").eq("colegio_id", colegioId!),
      ]);
      return {
        asis: asis.data ?? [], atr: atr.data ?? [], ret: ret.data ?? [],
        anots: anots.data ?? [], alumnos: alumnos.data ?? [], cursos: cursos.data ?? [],
      };
    },
  });

  const m = useMemo(() => {
    if (!data) return null;
    // null = sin registros en el período (se muestra como estado vacío, no como 0 %)
    const pres = (rows: typeof data.asis) => {
      const t = rows.length, p = rows.filter((r) => r.estado === "presente").length;
      return t ? Math.round((p / t) * 100) : null;
    };
    const asisToday = data.asis.filter((a) => a.fecha === today);
    const asisWeek = data.asis.filter((a) => a.fecha >= weekAgo);

    // ranking cursos por asistencia (ascendente: peor primero)
    const byCurso = new Map<string, { t: number; p: number }>();
    for (const r of data.asis) {
      const cur = byCurso.get(r.curso_id) ?? { t: 0, p: 0 };
      cur.t++; if (r.estado === "presente") cur.p++;
      byCurso.set(r.curso_id, cur);
    }
    const rankCursos = Array.from(byCurso.entries())
      .map(([cid, v]) => ({ cid, pct: Math.round((v.p / v.t) * 100), t: v.t }))
      .sort((a, b) => a.pct - b.pct);

    // estudiantes con menor asistencia + riesgo
    const byAlum = new Map<string, { t: number; p: number }>();
    for (const r of data.asis) {
      const cur = byAlum.get(r.alumno_id) ?? { t: 0, p: 0 };
      cur.t++; if (r.estado === "presente") cur.p++;
      byAlum.set(r.alumno_id, cur);
    }
    const rankAlum = Array.from(byAlum.entries())
      .map(([aid, v]) => ({ aid, pct: Math.round((v.p / v.t) * 100), t: v.t }))
      .filter((x) => x.t >= 5)
      .sort((a, b) => a.pct - b.pct);
    const enRiesgo = rankAlum.filter((x) => x.pct < minPct);

    // atrasos reiterados (>=3)
    const byAtrAlum = new Map<string, number>();
    for (const r of data.atr) byAtrAlum.set(r.alumno_id, (byAtrAlum.get(r.alumno_id) ?? 0) + 1);
    const atrasosReit = Array.from(byAtrAlum.entries()).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);

    // retiros frecuentes (>=2)
    const byRetAlum = new Map<string, number>();
    for (const r of data.ret) byRetAlum.set(r.alumno_id, (byRetAlum.get(r.alumno_id) ?? 0) + 1);
    const retirosFreq = Array.from(byRetAlum.entries()).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);

    return {
      pctToday: pres(asisToday), pctWeek: pres(asisWeek), pctMonth: pres(data.asis),
      totalAtrasos: data.atr.length, totalRetiros: data.ret.length,
      anotsNeg: data.anots.filter((x) => x.tipo === "negativa").length,
      rankCursos: rankCursos.slice(0, 6),
      rankAlum: rankAlum.slice(0, 8), enRiesgo,
      atrasosReit: atrasosReit.slice(0, 8), retirosFreq: retirosFreq.slice(0, 8),
      atrasosReitTotal: atrasosReit.length, retirosFreqTotal: retirosFreq.length,
    };
  }, [data, today, weekAgo, minPct]);

  const alumnoMap = useMemo(() => Object.fromEntries((data?.alumnos ?? []).map((a) => [a.id, a])), [data]);
  const cursoMap = useMemo(() => Object.fromEntries((data?.cursos ?? []).map((c) => [c.id, c])), [data]);

  /** Color e interpretación según el mínimo configurado en el panel. */
  const lecturaAsis = (pct: number | null): { tono: Tono; interpretacion?: string } => {
    if (pct === null) return { tono: "neutral" };
    if (pct >= minPct) return { tono: "exito", interpretacion: `Cumple el mínimo del ${minPct} %` };
    if (pct >= minPct - 10) return { tono: "advertencia", interpretacion: `Bajo el mínimo del ${minPct} %` };
    return { tono: "peligro", interpretacion: `Más de 10 puntos bajo el mínimo` };
  };

  return (
    <div>
      <PageHeader
        title="Inspectoría — Panel general"
        subtitle="Asistencia, atrasos, retiros y convivencia consolidados"
        actions={
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">% mínimo</label>
            <input type="number" min={50} max={100} value={minPct} onChange={(e) => setMinPct(Number(e.target.value))}
              className="w-16 bg-surface border border-border rounded-xl px-2 py-1 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30" />
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="bg-surface border border-border rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30">
              <option value={7}>7 días</option><option value={30}>30 días</option>
              <option value={90}>90 días</option><option value={180}>6 meses</option>
            </select>
          </div>
        }
      />

      {/* Accesos rápidos */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <QuickLink to="/asistencia" icon={ClipboardList} label="Asistencia diaria" tono="exito" />
        <QuickLink to="/inspectoria/atrasos" icon={Clock} label="Atrasos y retiros" tono="advertencia" />
        <QuickLink to="/inspectoria/convivencia" icon={ShieldCheck} label="Convivencia" tono="peligro" />
        <QuickLink to="/estadisticas" icon={TrendingDown} label="Reportes" tono="info" />
      </div>

      {isLoading || !m ? (
        <Cargando texto="Cargando indicadores…" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 mb-6">
            <StatCard icon={CalendarCheck} label="Asistencia hoy" value={m.pctToday === null ? null : `${m.pctToday} %`}
              vacio="Sin registros hoy" description="Presentes sobre el total registrado hoy" {...lecturaAsis(m.pctToday)} />
            <StatCard icon={CalendarRange} label="Asistencia 7 días" value={m.pctWeek === null ? null : `${m.pctWeek} %`}
              vacio="Sin registros en 7 días" description="Últimos 7 días" {...lecturaAsis(m.pctWeek)} />
            <StatCard icon={CheckCircle2} label={`Asistencia ${days} días`} value={m.pctMonth === null ? null : `${m.pctMonth} %`}
              vacio={`Sin registros en ${days} días`} description={`Período seleccionado (${days} días)`} {...lecturaAsis(m.pctMonth)} />
            <StatCard icon={Clock} label="Atrasos" value={m.totalAtrasos} to="/inspectoria/atrasos"
              description={`Registrados en los últimos ${days} días`}
              tono={m.atrasosReitTotal ? "advertencia" : m.totalAtrasos ? "info" : "exito"}
              interpretacion={!m.totalAtrasos ? "Sin atrasos en el período" : m.atrasosReitTotal ? `${m.atrasosReitTotal} estudiante(s) con 3 o más atrasos` : "Ningún estudiante con 3 o más atrasos"} />
            <StatCard icon={DoorOpen} label="Retiros" value={m.totalRetiros} to="/inspectoria/atrasos"
              description={`Retiros anticipados en ${days} días`} tono="info"
              interpretacion={!m.totalRetiros ? "Sin retiros en el período" : m.retirosFreqTotal ? `${m.retirosFreqTotal} estudiante(s) con 2 o más retiros` : "Ningún estudiante con 2 o más retiros"} />
            <StatCard icon={FileWarning} label="Anotaciones negativas" value={m.anotsNeg} to="/inspectoria/convivencia"
              description={`Registradas en ${days} días`}
              tono={m.anotsNeg ? "advertencia" : "exito"}
              interpretacion={m.anotsNeg ? "Revisar en Convivencia" : "Sin anotaciones negativas"} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title="Ranking de cursos (asistencia más baja)">
              {m.rankCursos.length === 0 ? <Empty /> : m.rankCursos.map((r) => (
                <Row key={r.cid} left={cursoMap[r.cid]?.nombre ?? "—"} right={`${r.pct}%`} bad={r.pct < minPct} />
              ))}
            </Card>

            <Card title={`Estudiantes en riesgo (< ${minPct}% asistencia)`} icon={AlertTriangle}>
              {m.enRiesgo.length === 0 ? <Empty /> : m.enRiesgo.slice(0, 10).map((r) => {
                const al = alumnoMap[r.aid];
                return (
                  <RowLink key={r.aid} to={`/estudiantes/${r.aid}`} left={nombreAlumno(al)} right={`${r.pct}%`} bad />
                );
              })}
            </Card>

            <Card title="Atrasos reiterados (≥ 3)" icon={Clock}>
              {m.atrasosReit.length === 0 ? <Empty /> : m.atrasosReit.map(([aid, n]) => {
                const al = alumnoMap[aid];
                return <RowLink key={aid} to={`/estudiantes/${aid}`} left={nombreAlumno(al)} right={`${n} atrasos`} />;
              })}
            </Card>

            <Card title="Retiros frecuentes (≥ 2)" icon={LogOut}>
              {m.retirosFreq.length === 0 ? <Empty /> : m.retirosFreq.map(([aid, n]) => {
                const al = alumnoMap[aid];
                return <RowLink key={aid} to={`/estudiantes/${aid}`} left={nombreAlumno(al)} right={`${n} retiros`} />;
              })}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function QuickLink({ to, icon: Icon, label, tono }: { to: string; icon: typeof Clock; label: string; tono: Tono }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card transition-colors hover:border-primary/40">
      <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${TONO_ICONO[tono]}`}>
        <Icon className="w-4 h-4" />
      </div>
      <span className="text-sm font-medium">{label}</span>
    </Link>
  );
}

function Card({ title, icon: Icon, children }: { title: string; icon?: typeof Clock; children: React.ReactNode }) {
  return (
    <div className="bg-surface border border-border rounded-2xl p-4 shadow-card">
      <div className="flex items-center gap-2 mb-3">
        {Icon && <Icon className="w-4 h-4 text-primary" />}
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Row({ left, right, bad }: { left: string; right: string; bad?: boolean }) {
  return (
    <div className="flex items-center justify-between text-sm py-1.5 border-b border-border last:border-0">
      <span className="truncate">{left}</span>
      <span className={`font-mono text-xs ${bad ? "text-destructive font-semibold" : ""}`}>{right}</span>
    </div>
  );
}
function RowLink({ to, left, right, bad }: { to: string; left: string; right: string; bad?: boolean }) {
  return (
    <Link to={to} className="flex items-center justify-between text-sm py-1.5 border-b border-border last:border-0 hover:bg-surface-2 -mx-2 px-2 rounded">
      <span className="truncate">{left}</span>
      <span className={`font-mono text-xs ${bad ? "text-destructive font-semibold" : ""}`}>{right}</span>
    </Link>
  );
}
function Empty() { return <div className="text-xs text-muted-foreground">Sin datos en el rango.</div>; }

/** «Apellidos, Nombres» sin mostrar undefined/null cuando falta algún dato. */
function nombreAlumno(al?: { apellidos?: string | null; nombres?: string | null } | null): string {
  if (!al) return "—";
  return [al.apellidos, al.nombres].map((x) => x?.trim()).filter(Boolean).join(", ") || "—";
}
