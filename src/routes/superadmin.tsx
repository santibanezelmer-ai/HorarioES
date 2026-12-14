import { createFileRoute, Link, Outlet, useChildMatches } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  ExternalLink,
  Power,
  Building2,
  Users,
  GraduationCap,
  CalendarRange,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/institucional";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  checkSuperadmin,
  listColegios,
  createColegio,
  toggleColegioActivo,
} from "@/lib/tenant.functions";
import {
  agregarPlataformaSuperadmin,
  fetchPlataformaSuperadmin,
  mensajeErrorIndicadores,
} from "@/lib/indicadores";

const fmtNum = (n: number) => new Intl.NumberFormat("es-CL").format(n);

export const Route = createFileRoute("/superadmin")({
  head: () => ({ meta: [{ title: "Superadmin — HorarioES" }] }),
  component: SuperadminRuta,
});

/**
 * /superadmin es padre de /superadmin/$id (ficha). Con una ficha activa se muestra la ruta hija;
 * si no, el listado. Sin este Outlet la ficha nunca se renderizaba.
 */
function SuperadminRuta() {
  const hijas = useChildMatches();
  return hijas.length > 0 ? <Outlet /> : <SuperadminPage />;
}

function SuperadminPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const qc = useQueryClient();

  const { data: chk, isLoading: checking } = useQuery({
    queryKey: ["is-superadmin", session?.user?.id],
    enabled: !!accessToken,
    queryFn: () => checkSuperadmin({ data: { accessToken: accessToken! } }),
  });

  const { data: colegios } = useQuery({
    queryKey: ["all-colegios"],
    enabled: !!accessToken && !!chk?.isSuperadmin,
    queryFn: () => listColegios({ data: { accessToken: accessToken! } }),
  });

  // Indicadores globales de plataforma desde v_indicadores_plataforma_superadmin (solo producción).
  const {
    data: prodMetricas = [],
    isLoading: cargandoMetricas,
    isError: errorMetricas,
    error: errMetricas,
    refetch: refetchMetricas,
    isFetching: reintentandoMetricas,
  } = useQuery({
    queryKey: ["plataforma-superadmin-v1"],
    enabled: !!accessToken && !!chk?.isSuperadmin,
    staleTime: 30_000,
    queryFn: () => fetchPlataformaSuperadmin(),
  });

  const totalesProd = useMemo(() => agregarPlataformaSuperadmin(prodMetricas), [prodMetricas]);

  // Tipo de colegio (producción, demo o prueba). Se lee aparte porque la lista proviene de un
  // módulo protegido; si la consulta falla, simplemente no se muestran las etiquetas.
  const { data: tipos } = useQuery({
    queryKey: ["colegios-tipo"],
    enabled: !!accessToken && !!chk?.isSuperadmin,
    queryFn: async () => {
      const { data, error } = await (
        supabase.from("colegios") as unknown as {
          select: (c: string) => Promise<{
            data: { id: string; tipo: string | null }[] | null;
            error: unknown;
          }>;
        }
      ).select("id, tipo");
      if (error) return {} as Record<string, string>;
      return Object.fromEntries(
        (data ?? []).map((r) => [r.id, r.tipo ?? "produccion"]),
      ) as Record<string, string>;
    },
  });

  const [nombre, setNombre] = useState("");
  const [slug, setSlug] = useState("");
  const [adminEmail, setAdminEmail] = useState("");

  const create = useMutation({
    mutationFn: async () =>
      createColegio({
        data: { accessToken: accessToken!, nombre, slug, adminEmail: adminEmail || undefined },
      }),
    onSuccess: () => {
      toast.success("Colegio creado");
      setNombre("");
      setSlug("");
      setAdminEmail("");
      qc.invalidateQueries({ queryKey: ["all-colegios"] });
      qc.invalidateQueries({ queryKey: ["plataforma-superadmin-v1"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Error"),
  });

  const toggle = useMutation({
    mutationFn: async (v: { id: string; activo: boolean }) =>
      toggleColegioActivo({ data: { accessToken: accessToken!, id: v.id, activo: v.activo } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["all-colegios"] }),
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Error"),
  });

  if (checking) return <div className="p-8"><Loader2 className="animate-spin" /></div>;
  if (!chk?.isSuperadmin) {
    return (
      <div className="p-8">
        <h1 className="text-xl font-bold">Acceso denegado</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Solo superadmin puede acceder a esta sección.
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Superadmin" subtitle="Gestión global de colegios" />

      {/* Métricas globales (excluye colegios demo y prueba) */}
      <div className="mb-6 max-w-4xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            Indicadores de plataforma (solo colegios en producción)
          </h2>
          <span className="text-xs text-muted-foreground">
            Excluye colegios marcados como Prueba o Demo
          </span>
        </div>
        {errorMetricas ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <span className="text-destructive">{mensajeErrorIndicadores(errMetricas)}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={reintentandoMetricas}
              onClick={() => refetchMetricas()}
            >
              Reintentar
            </Button>
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard
            icon={Building2}
            label="Colegios producción"
            isLoading={cargandoMetricas}
            value={fmtNum(totalesProd.colegiosProduccion)}
            description={`${fmtNum(colegios?.length ?? 0)} registrados en total`}
            tono="primario"
          />
          <StatCard
            icon={GraduationCap}
            label="Estudiantes activos"
            isLoading={cargandoMetricas}
            value={fmtNum(totalesProd.alumnosActivos)}
            description={
              totalesProd.alumnosRetirados > 0
                ? `${fmtNum(totalesProd.alumnosRetirados)} retirados`
                : "Vigentes en producción"
            }
            tono="exito"
          />
          <StatCard
            icon={Users}
            label="Docentes (cuentas)"
            isLoading={cargandoMetricas}
            value={`${fmtNum(totalesProd.docentesConCuenta)} / ${fmtNum(totalesProd.docentesTotal)}`}
            description={`${fmtNum(totalesProd.cursosTotal)} cursos activos`}
            tono="info"
          />
          <StatCard
            icon={CalendarRange}
            label="Bloques sin docente"
            isLoading={cargandoMetricas}
            value={fmtNum(totalesProd.slotsSinDocente)}
            description={`De ${fmtNum(totalesProd.slotsTotal)} bloques en producción`}
            tono={totalesProd.slotsSinDocente > 0 ? "advertencia" : "exito"}
          />
        </div>
        )}
      </div>

      <div className="grid max-w-4xl gap-6">
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">Crear colegio</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Nombre</Label>
              <Input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Colegio Ejemplo"
              />
            </div>
            <div>
              <Label>Slug</Label>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                placeholder="colegio-ejemplo"
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Email del admin (opcional, se invita)</Label>
              <Input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@colegio.cl"
              />
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!nombre || !slug || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            Crear colegio
          </Button>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
          <h2 className="mb-4 text-lg font-semibold">Colegios ({colegios?.length ?? 0})</h2>
          <div className="space-y-2">
            {colegios?.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-lg bg-surface-2 p-3"
              >
                <Link
                  to="/superadmin/$id"
                  params={{ id: c.id }}
                  className="min-w-0 flex-1 hover:opacity-80"
                >
                  <div className="font-medium">
                    {c.nombre}{" "}
                    {!c.activo && (
                      <span className="ml-2 text-xs text-muted-foreground">(inactivo)</span>
                    )}
                    {tipos?.[c.id] && tipos[c.id] !== "produccion" && (
                      <span className="ml-2 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-warning">
                        {tipos[c.id] === "prueba" ? "Prueba" : "Demo"}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">/{c.slug}</div>
                </Link>
                <div className="flex items-center gap-2">
                  <Link
                    to="/c/$slug/login"
                    params={{ slug: c.slug }}
                    className="flex items-center gap-1 text-sm text-primary hover:underline"
                  >
                    Login <ExternalLink className="h-3 w-3" />
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggle.mutate({ id: c.id, activo: !c.activo })}
                  >
                    <Power className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
            {(!colegios || colegios.length === 0) && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Sin colegios todavía
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
