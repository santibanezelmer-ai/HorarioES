// Dashboard institucional por rol (Fase 1 del rediseño, referencia intranet_escuela).
// Todas las cifras provienen de consultas reales bajo RLS y filtradas por colegio_id.
// Sin datos → estado vacío. No se muestran tendencias porque no hay series históricas.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  DoorOpen,
  GraduationCap,
  Info,
  Megaphone,
  NotebookPen,
  ShieldCheck,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { withRetry } from "@/lib/db-retry";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { primaryRole, ROLE_LABEL, type AppRole } from "@/lib/roles";
import { puedeVerRuta } from "@/lib/navegacion";
import type { ModuleId } from "@/lib/roles";
import { useColegioConfig, DEFAULT_CONFIG } from "@/lib/use-colegio-config";
import { useColegioActual } from "@/lib/use-colegio-actual";
import { useMyDocente } from "@/lib/use-my-docente";
import { useNotificaciones } from "@/lib/use-notificaciones";
import { QuickAction, SectionHeader, StatCard, type Tono } from "@/components/institucional";
import { EmptyState } from "@/components/EmptyState";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — HorarioES" }] }),
  component: Dashboard,
});

const PRIVILEGIADOS: AppRole[] = [
  "admin",
  "utp",
  "editor",
  "viewer",
  "direccion",
  "inspectoria",
  "superadmin",
];

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────
const hoyISO = () => new Date().toISOString().slice(0, 10);
const haceDiasISO = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const fmtNum = (n: number) => new Intl.NumberFormat("es-CL").format(n);
const fmtPct = (n: number) =>
  `${new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 }).format(n)} %`;

function saludo(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
}

/** Lectura de la asistencia frente a los umbrales configurados por el colegio. */
function lecturaAsistencia(
  pct: number,
  minimo: number,
  critico: number,
): { tono: Tono; texto: string } {
  if (pct >= minimo) return { tono: "exito", texto: `Cumple la referencia del ${minimo} %` };
  if (pct >= critico) return { tono: "advertencia", texto: `Bajo la referencia del ${minimo} %` };
  return { tono: "peligro", texto: `Riesgo crítico: bajo el ${critico} %` };
}

/** Escala chilena 1,0 a 7,0. */
function lecturaPromedio(p: number): { tono: Tono; texto: string } {
  if (p >= 6) return { tono: "exito", texto: "Nivel destacado (escala 1,0 a 7,0)" };
  if (p >= 5) return { tono: "primario", texto: "Nivel adecuado (escala 1,0 a 7,0)" };
  if (p >= 4) return { tono: "advertencia", texto: "Nivel suficiente (escala 1,0 a 7,0)" };
  return { tono: "peligro", texto: "Bajo el mínimo de aprobación (4,0)" };
}

/** Conteo exacto (head) tolerante a permisos: si RLS lo impide devuelve null (estado vacío). */
async function contar(
  q: () => PromiseLike<{ count: number | null; data: unknown; error: unknown }>,
): Promise<number | null> {
  const r = await withRetry(q);
  return r.error ? null : (r.count ?? 0);
}

// ── Métricas del establecimiento (personal directivo y administrativo) ────────────────────
function useMetricasColegio(habilitado: boolean) {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  return useQuery({
    queryKey: ["dashboard-institucional", colegioId],
    enabled: habilitado && !!colegioId,
    staleTime: 30_000,
    queryFn: async () => {
      const c = colegioId!;
      const hoy = hoyISO();
      const desde30 = haceDiasISO(30);
      const desde7 = haceDiasISO(7);
      const n = (
        t: "docentes" | "cursos" | "alumnos" | "schedule_slots" | "intranet_publicaciones",
      ) =>
        contar(() =>
          supabase.from(t).select("id", { count: "exact", head: true }).eq("colegio_id", c),
        );

      const [
        docentes,
        cursos,
        alumnos,
        slots,
        publicaciones,
        asist30Total,
        asist30Presentes,
        matriculasPendientes,
        atrasosHoy,
        retirosHoy,
        libro7,
        planifPorRevisar,
        califs,
        asistHoy,
        libroReciente,
        listaDocentes,
      ] = await Promise.all([
        n("docentes"),
        n("cursos"),
        n("alumnos"),
        n("schedule_slots"),
        n("intranet_publicaciones"),
        contar(() =>
          supabase
            .from("asistencias")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .gte("fecha", desde30),
        ),
        contar(() =>
          supabase
            .from("asistencias")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .gte("fecha", desde30)
            .in("estado", ["presente", "atrasado"]),
        ),
        contar(() =>
          supabase
            .from("matriculas")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .in("estado", ["solicitada", "en_revision", "observada"]),
        ),
        contar(() =>
          supabase
            .from("atrasos")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .eq("fecha", hoy),
        ),
        contar(() =>
          supabase
            .from("retiros")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .eq("fecha", hoy),
        ),
        contar(() =>
          supabase
            .from("libro_clases")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .gte("fecha", desde7),
        ),
        contar(() =>
          supabase
            .from("planificaciones")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .eq("estado", "entregada"),
        ),
        withRetry(() =>
          supabase.from("calificaciones").select("nota").eq("colegio_id", c).limit(1000),
        ),
        withRetry(() =>
          supabase.from("asistencias").select("curso_id").eq("colegio_id", c).eq("fecha", hoy),
        ),
        withRetry(() =>
          supabase
            .from("libro_clases")
            .select("id, fecha, contenido, docente_id")
            .eq("colegio_id", c)
            .order("fecha", { ascending: false })
            .limit(4),
        ),
        withRetry(() => supabase.from("docentes").select("id, nombre").eq("colegio_id", c)),
      ]);

      const notas = (califs.data ?? [])
        .map((x) => Number(x.nota))
        .filter((v) => !Number.isNaN(v) && v > 0);
      const docMap = new Map((listaDocentes.data ?? []).map((d) => [d.id, d.nombre]));
      return {
        docentes,
        cursos,
        alumnos,
        slots,
        publicaciones,
        asistencia30: asist30Total
          ? { pct: ((asist30Presentes ?? 0) / asist30Total) * 100, registros: asist30Total }
          : null,
        matriculasPendientes,
        atrasosHoy,
        retirosHoy,
        libro7,
        planifPorRevisar,
        promedio: notas.length
          ? { valor: notas.reduce((a, b) => a + b, 0) / notas.length, n: notas.length }
          : null,
        cursosConAsistenciaHoy: asistHoy.error
          ? null
          : new Set((asistHoy.data ?? []).map((x) => x.curso_id)).size,
        actividad: (libroReciente.data ?? []).map((l) => ({
          id: l.id,
          fecha: l.fecha,
          contenido: l.contenido,
          docente: l.docente_id ? (docMap.get(l.docente_id) ?? "Docente") : "Docente",
        })),
      };
    },
  });
}

// ── Métricas del docente ───────────────────────────────────────────────────────────────────
function useMetricasDocente(habilitado: boolean) {
  const { profile } = useAuth();
  const colegioId = profile?.colegio_id;
  const { data: docente, isLoading: cargandoDocente } = useMyDocente();
  const consulta = useQuery({
    queryKey: ["dashboard-docente", colegioId, docente?.id],
    enabled: habilitado && !!colegioId && !!docente?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const c = colegioId!;
      const d = docente!.id;
      const js = new Date().getDay(); // 0 domingo … 6 sábado
      const dia = js >= 1 && js <= 5 ? js - 1 : null; // 0 = lunes en schedule_slots
      const [misSlots, libro7, planifPend, bloques] = await Promise.all([
        withRetry(() =>
          supabase
            .from("schedule_slots")
            .select("id, dia, slot, curso_id, asignatura_id")
            .eq("colegio_id", c)
            .eq("docente_id", d),
        ),
        contar(() =>
          supabase
            .from("libro_clases")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .eq("docente_id", d)
            .gte("fecha", haceDiasISO(7)),
        ),
        contar(() =>
          supabase
            .from("planificaciones")
            .select("id", { count: "exact", head: true })
            .eq("colegio_id", c)
            .eq("docente_id", d)
            .eq("estado", "pendiente"),
        ),
        withRetry(() =>
          supabase
            .from("bloques")
            .select("nombre, hora, orden, tipo")
            .eq("colegio_id", c)
            .order("orden"),
        ),
      ]);
      const slots = misSlots.data ?? [];
      const cursoIds = [...new Set(slots.map((s) => s.curso_id))];
      const asigIds = [
        ...new Set(slots.map((s) => s.asignatura_id).filter((x): x is string => !!x)),
      ];
      const [cursos, asigs] = await Promise.all([
        cursoIds.length
          ? withRetry(() => supabase.from("cursos").select("id, nombre").in("id", cursoIds))
          : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
        asigIds.length
          ? withRetry(() => supabase.from("asignaturas").select("id, nombre").in("id", asigIds))
          : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
      ]);
      const cMap = new Map((cursos.data ?? []).map((x) => [x.id, x.nombre]));
      const aMap = new Map((asigs.data ?? []).map((x) => [x.id, x.nombre]));
      const bMap = new Map(
        (bloques.data ?? []).filter((b) => b.tipo === "clase").map((b) => [b.orden, b]),
      );
      const hoy =
        dia === null
          ? []
          : slots
              .filter((s) => s.dia === dia)
              .sort((a, b) => a.slot - b.slot)
              .map((s) => ({
                id: s.id,
                bloque: bMap.get(s.slot)?.nombre ?? `Bloque ${s.slot}`,
                hora: bMap.get(s.slot)?.hora ?? null,
                curso: cMap.get(s.curso_id) ?? "Curso",
                asignatura: s.asignatura_id ? (aMap.get(s.asignatura_id) ?? null) : null,
              }));
      return {
        esDiaHabil: dia !== null,
        clasesHoy: hoy,
        cursos: cursoIds.length,
        libro7,
        planifPend,
      };
    },
  });
  return { docente, cargandoDocente, ...consulta };
}

// ── Componentes del dashboard ─────────────────────────────────────────────────────────────
interface Accion {
  icon: LucideIcon;
  label: string;
  to: string;
  modulo: ModuleId;
  descripcion?: string;
  tono?: Tono;
}

function Hero({
  nombre,
  rol,
  colegio,
  mensaje,
  acciones,
}: {
  nombre: string;
  rol: string;
  colegio?: string | null;
  mensaje: string;
  acciones: Accion[];
}) {
  const fecha = useMemo(
    () =>
      new Intl.DateTimeFormat("es-CL", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date()).replace(/^\p{L}/u, (c) => c.toUpperCase()),
    [],
  );
  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-hero p-6 text-white shadow-elegant md:p-8">
      <div
        className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-sky-400/10 blur-2xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-24 right-24 h-56 w-56 rounded-full bg-white/5 blur-2xl"
        aria-hidden
      />
      <div className="relative max-w-3xl">
        <div className="mb-3 inline-flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold text-sky-100 backdrop-blur">
          <span>{fecha}</span>
          {colegio && (
            <>
              <span aria-hidden>•</span>
              <span>{colegio}</span>
            </>
          )}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl text-balance">
          {saludo()}, {nombre}
        </h1>
        <p className="mt-2 text-sm font-medium text-slate-200">
          <span className="font-bold text-white">{rol}</span> · {mensaje}
        </p>
        {acciones.length > 0 && (
          <div className="mt-6 flex flex-wrap gap-2">
            {acciones.map((a, i) => (
              <QuickAction
                key={a.to}
                icon={a.icon}
                label={a.label}
                to={a.to}
                variante={i === 0 ? "hero-principal" : "hero"}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Alertas() {
  const { data: notifs = [], isLoading } = useNotificaciones();
  if (isLoading) return null;
  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
      <SectionHeader
        title="Alertas operativas"
        icon={AlertTriangle}
        description="Calculadas con los registros del colegio"
      />
      {notifs.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-xs font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> Todo al día, sin alertas operativas
          pendientes.
        </div>
      ) : (
        <ul className="space-y-2">
          {notifs.slice(0, 4).map((n) => {
            const Icon =
              n.severity === "critical"
                ? AlertCircle
                : n.severity === "warning"
                  ? AlertTriangle
                  : Info;
            const color =
              n.severity === "critical"
                ? "text-destructive"
                : n.severity === "warning"
                  ? "text-warning"
                  : "text-info";
            const cuerpo = (
              <div className="flex gap-2.5 rounded-xl border border-border/70 p-3 transition hover:bg-surface-2">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground">{n.title}</div>
                  {n.detail && (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{n.detail}</div>
                  )}
                </div>
              </div>
            );
            return <li key={n.id}>{n.to ? <Link to={n.to}>{cuerpo}</Link> : cuerpo}</li>;
          })}
        </ul>
      )}
    </div>
  );
}

function ActividadLibro({
  items,
}: {
  items: { id: string; fecha: string; contenido: string; docente: string }[];
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
      <SectionHeader
        title="Actividad del libro de clases"
        icon={Activity}
        action={
          <Link to="/libro-clases" className="text-xs font-semibold text-primary hover:underline">
            Ver libro
          </Link>
        }
      />
      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Sin registros recientes en el libro de clases.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {items.map((a) => (
            <li key={a.id} className="rounded-xl bg-surface-2 p-3">
              <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-semibold text-foreground">{a.docente}</span>
                <span className="shrink-0 font-mono text-muted-foreground">{a.fecha}</span>
              </div>
              <p className="line-clamp-2 text-[11px] text-muted-foreground">{a.contenido}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Página ────────────────────────────────────────────────────────────────────────────────
function Dashboard() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const { data: roles = [], isLoading: rolesLoading } = useUserRoles();
  const { data: colegio } = useColegioActual();
  const { data: cfg = DEFAULT_CONFIG } = useColegioConfig();
  const role = primaryRole(roles);

  const isPlatformOnly = roles.includes("superadmin") && roles.every((r) => r === "superadmin");
  const isDocenteOnly = roles.includes("docente") && !roles.some((r) => PRIVILEGIADOS.includes(r));
  const isApoderadoOnly =
    roles.includes("apoderado") && !roles.some((r) => [...PRIVILEGIADOS, "docente"].includes(r));

  // Inicio propio de la plataforma y de las familias (sin cambios). El docente ahora tiene su dashboard.
  useEffect(() => {
    if (rolesLoading) return;
    if (isPlatformOnly) navigate({ to: "/superadmin", replace: true });
    else if (isApoderadoOnly) navigate({ to: "/intranet", replace: true });
  }, [isApoderadoOnly, isPlatformOnly, rolesLoading, navigate]);

  const institucional = !rolesLoading && !isDocenteOnly && !isPlatformOnly && !isApoderadoOnly;
  const { data: m, isLoading: mCargando } = useMetricasColegio(institucional);
  const doc = useMetricasDocente(!rolesLoading && isDocenteOnly);

  const nombre = (profile?.display_name || user?.email || "").split(/[\s@]/)[0] || "Bienvenido";
  const rolEtiqueta = ROLE_LABEL[isDocenteOnly ? "docente" : role];
  const accionesPermitidas = (lista: Accion[]) =>
    lista.filter((a) => puedeVerRuta(roles, a.modulo, a.to));

  if (rolesLoading || isPlatformOnly || isApoderadoOnly) {
    return (
      <div className="space-y-6">
        <div className="h-48 animate-pulse rounded-3xl bg-muted" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  // ── Docente ──
  if (isDocenteOnly) {
    const d = doc.data;
    const acciones = accionesPermitidas([
      {
        icon: ClipboardCheck,
        label: "Registrar asistencia",
        to: "/asistencia",
        modulo: "mi-trabajo",
      },
      { icon: BookOpen, label: "Libro de clases", to: "/libro-clases", modulo: "mi-trabajo" },
      { icon: Award, label: "Calificaciones", to: "/calificaciones", modulo: "mi-trabajo" },
      { icon: CalendarClock, label: "Mi horario", to: "/mis-clases", modulo: "mi-trabajo" },
    ]);
    const sinVinculo = !doc.cargandoDocente && !doc.docente;
    return (
      <div className="space-y-6">
        <Hero
          nombre={nombre}
          rol={rolEtiqueta}
          colegio={colegio?.nombre}
          mensaje={
            d?.esDiaHabil === false
              ? "Hoy no hay clases en tu horario. Revisa tus planificaciones y registros pendientes."
              : "Tu jornada de hoy, tus cursos y tus registros pendientes."
          }
          acciones={acciones}
        />
        {sinVinculo ? (
          <EmptyState
            icon={Users}
            title="Tu cuenta aún no está vinculada a una ficha docente"
            description="Pide a la administración del colegio que vincule tu usuario a tu ficha para ver tu horario e indicadores."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                icon={CalendarClock}
                label="Clases de hoy"
                to="/mis-clases"
                isLoading={doc.isLoading || doc.cargandoDocente}
                value={d ? (d.esDiaHabil ? d.clasesHoy.length : null) : null}
                vacio={d && !d.esDiaHabil ? "Sin clases (fin de semana)" : "Sin clases hoy"}
                description="Bloques asignados en tu horario para hoy"
                interpretacion={
                  d?.clasesHoy.length
                    ? `Primera: ${d.clasesHoy[0].bloque}${d.clasesHoy[0].hora ? ` · ${d.clasesHoy[0].hora}` : ""}`
                    : undefined
                }
              />
              <StatCard
                icon={Users}
                label="Cursos en tu horario"
                to="/mis-cursos"
                isLoading={doc.isLoading || doc.cargandoDocente}
                value={d?.cursos ? d.cursos : null}
                vacio="Sin cursos asignados"
                description="Cursos distintos en tus bloques semanales"
              />
              <StatCard
                icon={BookOpen}
                label="Libro de clases (7 días)"
                to="/libro-clases"
                isLoading={doc.isLoading || doc.cargandoDocente}
                value={d?.libro7 ?? null}
                vacio="Sin registros recientes"
                description="Registros que ingresaste en la última semana"
                tono={d?.libro7 ? "exito" : "advertencia"}
                interpretacion={d?.libro7 === 0 ? "Sin registros en los últimos 7 días" : undefined}
              />
              <StatCard
                icon={NotebookPen}
                label="Planificaciones pendientes"
                to="/planificaciones"
                isLoading={doc.isLoading || doc.cargandoDocente}
                value={d?.planifPend ?? null}
                description="Planificaciones en estado pendiente"
                tono={d?.planifPend ? "advertencia" : "exito"}
                interpretacion={
                  d?.planifPend === 0
                    ? "Todas entregadas"
                    : d?.planifPend
                      ? "Por completar y entregar"
                      : undefined
                }
              />
            </div>
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
              <SectionHeader
                title="Tu día"
                icon={Clock}
                description="Clases de hoy según tu horario"
                action={
                  <Link
                    to="/mis-clases"
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Ver semana
                  </Link>
                }
              />
              {doc.isLoading || doc.cargandoDocente ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />
                  ))}
                </div>
              ) : !d?.clasesHoy.length ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {d?.esDiaHabil === false
                    ? "Hoy es fin de semana: no hay clases en tu horario."
                    : "No tienes clases asignadas hoy."}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {d.clasesHoy.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 py-3">
                      <span className="w-20 shrink-0 text-xs font-bold text-primary">
                        {c.hora ?? c.bloque}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {c.curso}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.asignatura ?? c.bloque}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // ── Personal directivo y administrativo ──
  const minimo = cfg.asistencia_min_pct;
  const critico = cfg.riesgo_critico_pct;
  const asis = m?.asistencia30 ? lecturaAsistencia(m.asistencia30.pct, minimo, critico) : null;
  const prom = m?.promedio ? lecturaPromedio(m.promedio.valor) : null;
  const cursosTotal = m?.cursos ?? 0;
  const conAsisHoy = m?.cursosConAsistenciaHoy ?? null;
  const findeSemana = [0, 6].includes(new Date().getDay());

  const K = {
    estudiantes: (
      <StatCard
        key="est"
        icon={GraduationCap}
        label="Estudiantes"
        to="/estudiantes"
        isLoading={mCargando}
        value={m?.alumnos ? fmtNum(m.alumnos) : null}
        vacio="Sin estudiantes registrados"
        description="Estudiantes registrados en el colegio"
      />
    ),
    docentes: (
      <StatCard
        key="doc"
        icon={Users}
        label="Docentes"
        to="/docentes"
        isLoading={mCargando}
        value={m?.docentes ? fmtNum(m.docentes) : null}
        vacio="Sin docentes registrados"
        description="Equipo docente en nómina"
      />
    ),
    cursos: (
      <StatCard
        key="cur"
        icon={ClipboardList}
        label="Cursos activos"
        to="/cursos"
        isLoading={mCargando}
        value={m?.cursos ? fmtNum(m.cursos) : null}
        vacio="Sin cursos configurados"
        description="Cursos configurados este período"
      />
    ),
    matricula: (
      <StatCard
        key="mat"
        icon={ClipboardList}
        label="Matrículas pendientes"
        to="/matricula"
        isLoading={mCargando}
        value={m?.matriculasPendientes ?? null}
        vacio="Sin acceso a matrícula"
        description="Solicitudes, en revisión u observadas"
        tono={m?.matriculasPendientes ? "advertencia" : "exito"}
        interpretacion={
          m?.matriculasPendientes === 0
            ? "Sin solicitudes por revisar"
            : m?.matriculasPendientes
              ? "Requieren revisión de secretaría"
              : undefined
        }
      />
    ),
    asistencia: (
      <StatCard
        key="asi"
        icon={CheckCircle2}
        label="Asistencia (30 días)"
        to="/asistencia"
        isLoading={mCargando}
        value={m?.asistencia30 ? fmtPct(m.asistencia30.pct) : null}
        vacio="Sin registros en 30 días"
        description={
          m?.asistencia30
            ? `${fmtNum(m.asistencia30.registros)} registros · presentes y atrasos`
            : "Presentes y atrasos sobre el total"
        }
        tono={asis?.tono ?? "primario"}
        interpretacion={asis?.texto}
      />
    ),
    asistenciaHoy: (
      <StatCard
        key="ahoy"
        icon={ClipboardCheck}
        label="Asistencia de hoy"
        to="/asistencia"
        isLoading={mCargando}
        value={conAsisHoy === null || !cursosTotal ? null : `${conAsisHoy} de ${cursosTotal}`}
        vacio={findeSemana ? "Fin de semana" : "Sin datos de cursos"}
        description="Cursos con asistencia registrada hoy"
        tono={
          conAsisHoy !== null && cursosTotal && conAsisHoy >= cursosTotal ? "exito" : "advertencia"
        }
        interpretacion={
          conAsisHoy === null || !cursosTotal
            ? undefined
            : conAsisHoy >= cursosTotal
              ? "Todos los cursos registrados"
              : findeSemana
                ? "Fin de semana"
                : `Faltan ${cursosTotal - conAsisHoy} cursos`
        }
      />
    ),
    promedio: (
      <StatCard
        key="pro"
        icon={Award}
        label="Promedio de notas"
        to="/calificaciones"
        isLoading={mCargando}
        value={m?.promedio ? m.promedio.valor.toFixed(1).replace(".", ",") : null}
        vacio="Sin calificaciones"
        description={
          m?.promedio
            ? `Sobre ${fmtNum(m.promedio.n)} calificaciones${m.promedio.n >= 1000 ? " (muestra de 1.000)" : ""}`
            : "Escala 1,0 a 7,0"
        }
        tono={prom?.tono ?? "primario"}
        interpretacion={prom?.texto}
      />
    ),
    comunicados: (
      <StatCard
        key="com"
        icon={Megaphone}
        label="Comunicados"
        to="/intranet"
        isLoading={mCargando}
        value={m?.publicaciones ? fmtNum(m.publicaciones) : null}
        vacio="Sin comunicados"
        description="Publicaciones de la intranet"
        tono="info"
      />
    ),
    atrasos: (
      <StatCard
        key="atr"
        icon={Clock}
        label="Atrasos de hoy"
        to="/inspectoria/atrasos"
        isLoading={mCargando}
        value={m?.atrasosHoy ?? null}
        vacio="Sin acceso"
        description="Atrasos registrados en portería hoy"
        tono={m?.atrasosHoy ? "advertencia" : "exito"}
        interpretacion={m?.atrasosHoy === 0 ? "Sin atrasos registrados" : undefined}
      />
    ),
    retiros: (
      <StatCard
        key="ret"
        icon={DoorOpen}
        label="Retiros de hoy"
        to="/inspectoria/atrasos"
        isLoading={mCargando}
        value={m?.retirosHoy ?? null}
        vacio="Sin acceso"
        description="Retiros anticipados registrados hoy"
        tono="info"
      />
    ),
    libro: (
      <StatCard
        key="lib"
        icon={BookOpen}
        label="Libro de clases (7 días)"
        to="/libro-clases"
        isLoading={mCargando}
        value={m?.libro7 ?? null}
        vacio="Sin acceso"
        description="Registros de clases en la última semana"
        tono={m?.libro7 ? "exito" : "advertencia"}
        interpretacion={m?.libro7 === 0 ? "Sin registros en la última semana" : undefined}
      />
    ),
    planif: (
      <StatCard
        key="pla"
        icon={NotebookPen}
        label="Planificaciones por revisar"
        to="/planificaciones"
        isLoading={mCargando}
        value={m?.planifPorRevisar ?? null}
        vacio="Sin acceso"
        description="Entregadas por docentes y pendientes de revisión"
        tono={m?.planifPorRevisar ? "advertencia" : "exito"}
        interpretacion={m?.planifPorRevisar === 0 ? "Revisión al día" : undefined}
      />
    ),
    horario: (
      <StatCard
        key="hor"
        icon={CalendarRange}
        label="Bloques de horario"
        to="/horarios"
        isLoading={mCargando}
        value={m?.slots ? fmtNum(m.slots) : null}
        vacio="Horario sin generar"
        description="Bloques semanales asignados"
      />
    ),
  };

  const vista: { mensaje: string; kpis: React.ReactNode[]; acciones: Accion[] } =
    role === "direccion"
      ? {
          mensaje: "Indicadores ejecutivos del establecimiento.",
          kpis: [
            K.asistencia,
            K.matricula,
            K.promedio,
            K.estudiantes,
            K.asistenciaHoy,
            K.atrasos,
            K.libro,
            K.comunicados,
          ],
          acciones: [
            { icon: BarChart3, label: "Panel Dirección", to: "/direccion", modulo: "analitica" },
            { icon: ClipboardList, label: "Matrícula", to: "/matricula", modulo: "academico" },
            { icon: ShieldCheck, label: "Inspectoría", to: "/inspectoria", modulo: "inspectoria" },
            { icon: BarChart3, label: "Estadísticas", to: "/estadisticas", modulo: "analitica" },
          ],
        }
      : role === "utp"
        ? {
            mensaje: "Gestión técnico-pedagógica: horarios, cobertura y planificación.",
            kpis: [
              K.docentes,
              K.cursos,
              K.horario,
              K.promedio,
              K.planif,
              K.libro,
              K.asistencia,
              K.estudiantes,
            ],
            acciones: [
              {
                icon: CalendarRange,
                label: "Generar horarios",
                to: "/generar-horarios",
                modulo: "horarios",
              },
              {
                icon: NotebookPen,
                label: "Planificaciones",
                to: "/planificaciones",
                modulo: "curriculum",
              },
              {
                icon: BarChart3,
                label: "Cobertura curricular",
                to: "/curriculum/cobertura",
                modulo: "curriculum",
              },
              { icon: Award, label: "Calificaciones", to: "/calificaciones", modulo: "mi-trabajo" },
            ],
          }
        : role === "inspectoria"
          ? {
              mensaje: "Asistencia, puntualidad y convivencia de la jornada.",
              kpis: [K.asistenciaHoy, K.atrasos, K.retiros, K.asistencia, K.estudiantes],
              acciones: [
                {
                  icon: ClipboardCheck,
                  label: "Pasar asistencia",
                  to: "/asistencia",
                  modulo: "mi-trabajo",
                },
                {
                  icon: Clock,
                  label: "Atrasos y retiros",
                  to: "/inspectoria/atrasos",
                  modulo: "inspectoria",
                },
                {
                  icon: ShieldCheck,
                  label: "Convivencia",
                  to: "/inspectoria/convivencia",
                  modulo: "inspectoria",
                },
                {
                  icon: GraduationCap,
                  label: "Estudiantes",
                  to: "/estudiantes",
                  modulo: "academico",
                },
              ],
            }
          : {
              mensaje: "Panel institucional de administración del colegio.",
              kpis: [
                K.estudiantes,
                K.docentes,
                K.cursos,
                K.matricula,
                K.asistencia,
                K.asistenciaHoy,
                K.promedio,
                K.comunicados,
              ],
              acciones: [
                {
                  icon: ClipboardList,
                  label: "Gestión de matrícula",
                  to: "/matricula",
                  modulo: "academico",
                },
                { icon: CalendarRange, label: "Horarios", to: "/horarios", modulo: "horarios" },
                { icon: Users, label: "Docentes", to: "/docentes", modulo: "academico" },
                {
                  icon: BarChart3,
                  label: "Estadísticas",
                  to: "/estadisticas",
                  modulo: "analitica",
                },
              ],
            };
  const acciones = accionesPermitidas(vista.acciones);
  const accesos = accionesPermitidas([
    {
      icon: ClipboardList,
      label: "Matrícula",
      descripcion: "Postulaciones, fichas y documentos",
      to: "/matricula",
      modulo: "academico",
    },
    {
      icon: CalendarRange,
      label: "Horarios",
      descripcion: "Grilla oficial y generador",
      to: "/horarios",
      modulo: "horarios",
      tono: "info",
    },
    {
      icon: ClipboardCheck,
      label: "Asistencia",
      descripcion: "Registro diario por curso",
      to: "/asistencia",
      modulo: "mi-trabajo",
      tono: "exito",
    },
    {
      icon: BookOpen,
      label: "Libro de clases",
      descripcion: "Registro de contenidos",
      to: "/libro-clases",
      modulo: "mi-trabajo",
    },
    {
      icon: Award,
      label: "Calificaciones",
      descripcion: "Notas por curso y asignatura",
      to: "/calificaciones",
      modulo: "mi-trabajo",
      tono: "advertencia",
    },
    {
      icon: ShieldCheck,
      label: "Inspectoría",
      descripcion: "Atrasos, retiros y convivencia",
      to: "/inspectoria",
      modulo: "inspectoria",
      tono: "peligro",
    },
  ]);

  return (
    <div className="space-y-6">
      <Hero
        nombre={nombre}
        rol={rolEtiqueta}
        colegio={colegio?.nombre}
        mensaje={vista.mensaje}
        acciones={acciones}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{vista.kpis}</div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {accesos.length > 0 && (
            <div>
              <SectionHeader
                title="Accesos rápidos"
                description="Módulos habilitados para tu rol"
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {accesos.map((a) => (
                  <QuickAction
                    key={a.to}
                    icon={a.icon}
                    label={a.label}
                    description={a.descripcion}
                    to={a.to}
                    tono={a.tono}
                  />
                ))}
              </div>
            </div>
          )}
          <Alertas />
        </div>
        <ActividadLibro items={m?.actividad ?? []} />
      </div>
    </div>
  );
}
