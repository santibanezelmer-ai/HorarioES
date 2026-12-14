import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, BookOpen, CalendarRange, Info, Users, AlertTriangle } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useUserRoles } from "@/lib/use-role";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Cargando, StatCard } from "@/components/institucional";
import {
  fetchCargaDocente,
  fetchResumenColegio,
  mensajeErrorIndicadores,
  puedeVerIndicadoresGestionAcademica,
} from "@/lib/indicadores";

const fmtNum = (n: number) => new Intl.NumberFormat("es-CL").format(n);

export const Route = createFileRoute("/estadisticas")({
  head: () => ({ meta: [{ title: "Estadísticas UTP — HorarioES" }] }),
  component: EstadisticasPage,
});

function EstadisticasPage() {
  const { profile } = useAuth();
  const { data: roles = [], isLoading: rolesLoading } = useUserRoles();
  const colegioId = profile?.colegio_id;
  const autorizado = puedeVerIndicadoresGestionAcademica(roles);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["estadisticas-v2", colegioId],
    enabled: !!colegioId && !rolesLoading && autorizado,
    staleTime: 30_000,
    queryFn: async () => {
      const [docentes, resumen] = await Promise.all([
        fetchCargaDocente(colegioId!),
        fetchResumenColegio(colegioId!),
      ]);
      return { docentes, resumen };
    },
  });

  if (rolesLoading || (autorizado && isLoading)) return <Cargando texto="Cargando estadísticas…" />;

  if (!autorizado) {
    return (
      <div>
        <PageHeader title="Estadísticas UTP" subtitle="Bloques asignados y seguimiento docente" />
        <EmptyState
          icon={BarChart3}
          title="Acceso restringido"
          description="Las estadísticas de carga y seguimiento docente están disponibles solo para Dirección, UTP y Administración."
        />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Estadísticas UTP" subtitle="Bloques asignados y seguimiento docente" />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm shadow-card">
          <div className="flex items-center gap-2.5 text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{mensajeErrorIndicadores(error)}</span>
          </div>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  const rows = data?.docentes ?? [];
  const resumen = data?.resumen ?? null;

  if (rows.length === 0) {
    return (
      <div>
        <PageHeader title="Estadísticas UTP" subtitle="Bloques asignados y seguimiento docente" />
        <EmptyState
          icon={BarChart3}
          title="Sin datos disponibles"
          description="Aún no hay docentes registrados en este colegio."
        />
      </div>
    );
  }

  const totalBloquesAsignados = rows.reduce((a, r) => a + r.bloques_asignados, 0);
  const conCuenta = rows.filter((r) => r.tiene_cuenta).length;
  const conHorasUtp = rows.filter((r) => r.tiene_horas_utp).length;
  const conLibro30d = rows.filter((r) => r.libro_30d_registros > 0).length;

  return (
    <div>
      <PageHeader
        title="Estadísticas UTP"
        subtitle={`${fmtNum(rows.length)} docentes · ${fmtNum(totalBloquesAsignados)} bloques asignados como titular`}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          icon={Users}
          label="Docentes en nómina"
          value={fmtNum(rows.length)}
          description={`${fmtNum(conCuenta)} con cuenta activa · ${fmtNum(conHorasUtp)} con hrs UTP declaradas`}
          tono="primario"
          to="/docentes"
        />
        <StatCard
          icon={CalendarRange}
          label="Bloques asignados"
          value={fmtNum(totalBloquesAsignados)}
          description="Bloques semanales en horario (duración variable)"
          tono="info"
          to="/horarios"
        />
        <StatCard
          icon={AlertTriangle}
          label="Bloques sin docente"
          value={resumen ? fmtNum(resumen.slots_sin_docente) : "—"}
          description="Bloques con asignatura sin docente titular"
          tono={resumen && resumen.slots_sin_docente > 0 ? "advertencia" : "exito"}
          to="/conflictos"
        />
        <StatCard
          icon={BookOpen}
          label="Libro de clases (30d)"
          value={`${fmtNum(conLibro30d)} / ${fmtNum(rows.length)}`}
          description="Docentes con registros en los últimos 30 días exactos"
          tono={conLibro30d > 0 ? "exito" : "advertencia"}
          to="/libro-clases"
        />
      </div>

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-border bg-surface-2 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          <strong>Bloques asignados</strong> cuenta bloques semanales de <code>schedule_slots</code>{" "}
          (cuya duración puede variar entre 30, 35 y 45 minutos) y <strong>no equivale</strong> a horas pedagógicas.
          Las <strong>Horas UTP declaradas</strong> se muestran por separado sin restar unidades distintas.
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Docente</th>
                <th className="px-4 py-2.5 text-left font-medium">Cuenta</th>
                <th className="px-4 py-2.5 text-right font-medium">Bloques titular</th>
                <th className="px-4 py-2.5 text-right font-medium">Bloques asist.</th>
                <th className="px-4 py-2.5 text-right font-medium">Horas UTP declaradas</th>
                <th className="px-4 py-2.5 text-right font-medium">Libro (30d)</th>
                <th className="px-4 py-2.5 text-right font-medium">Planificaciones</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.docente_id} className="border-t border-border hover:bg-surface-2/40">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: r.color }}
                      />
                      <span className="truncate font-medium">{r.nombre}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-medium ${
                        r.tiene_cuenta
                          ? "bg-success/15 text-success"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {r.tiene_cuenta ? "Activa" : "Pendiente"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                    {r.bloques_asignados}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                    {r.bloques_asistente || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                    {r.horas_utp_declaradas !== null && r.horas_utp_declaradas > 0
                      ? `${r.horas_utp_declaradas} hrs`
                      : "No declarada"}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.libro_30d_registros}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                    {r.planif_total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
