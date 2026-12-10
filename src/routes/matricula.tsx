import { createFileRoute, Link, useNavigate, Outlet, useChildMatches } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardCheck,
  Search,
  Filter,
  Download,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  Users,
  Eye,
  FileSpreadsheet,
  Check,
  X,
  UserPlus,
  Calendar,
  Settings2,
  Power,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import {
  PeriodosMatriculaDialog,
  evaluarEstadoPeriodo,
  formatearFechaCL,
} from "@/components/PeriodosMatriculaDialog";
import {
  getPeriodosMatricula,
  togglePeriodoMatricula,
} from "@/lib/periodos-matricula.functions";
import { validateRut, formatRut } from "@/lib/rut";
import type { Matricula, MatriculaEstado } from "@/lib/matricula.types";

import { Button } from "@/components/ui/button";
import { Cargando, DataTable, StatCard } from "@/components/institucional";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useColegioActual } from "@/lib/use-colegio-actual";
import { slugPortalPublico } from "@/lib/portal-publico";
import { FichaMatriculaVista } from "@/components/matricula/FichaMatriculaVista";
import { AprobadoresDialog } from "@/components/matricula/AprobadoresDialog";
import { usePermisosMatricula } from "@/lib/use-permisos-matricula";
import {
  ESTADOS_PENDIENTES,
  erroresParaGuardar,
  filtrarMatriculas,
  leerVerificacion,
  mensajeErrorMatricula,
  observacionesParaOficializar,
  sePuedeOficializar,
  type FiltrosMatricula,
} from "@/lib/matricula-revision";
export const Route = createFileRoute("/matricula")({
  head: () => ({ meta: [{ title: "Matrícula — HorarioES" }] }),
  component: MatriculaAdminRuta,
});

/**
 * /matricula es padre de /matricula/$id (ficha). Con una ficha activa se muestra la ruta hija;
 * si no, el listado. Sin este Outlet la ficha nunca se renderizaba.
 */
function MatriculaAdminRuta() {
  const hijas = useChildMatches();
  return hijas.length > 0 ? <Outlet /> : <MatriculaAdminPage />;
}

const ESTADO_BADGE: Record<
  MatriculaEstado,
  { label: string; bg: string; text: string; border: string }
> = {
  borrador: {
    label: "Borrador",
    bg: "bg-muted",
    text: "text-muted-foreground",
    border: "border-border",
  },
  solicitada: {
    label: "Nueva Solicitud",
    bg: "bg-info/10",
    text: "text-info",
    border: "border-info/30",
  },
  en_revision: {
    label: "En Revisión",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
  },
  observada: {
    label: "Observada",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
  },
  verificada: {
    label: "Verificada",
    bg: "bg-primary/10",
    text: "text-primary",
    border: "border-primary/30",
  },
  aprobada: {
    label: "Matriculado(a)",
    bg: "bg-success/10",
    text: "text-success",
    border: "border-success/30",
  },
  rechazada: {
    label: "Rechazada",
    bg: "bg-destructive/10",
    text: "text-destructive",
    border: "border-destructive/30",
  },
  retirada: {
    label: "Retirado(a)",
    bg: "bg-muted",
    text: "text-muted-foreground",
    border: "border-border",
  },
};

function MatriculaAdminPage() {
  const { profile, session } = useAuth();
  const { permisos } = usePermisosMatricula();
  const [fichaVista, setFichaVista] = useState<{ m: Matricula | null; anio: number | null } | null>(null);
  const [verAprobadores, setVerAprobadores] = useState(false);
  // Portal público del colegio de la sesión; sin slug válido el botón no se muestra.
  const { data: colegioActual } = useColegioActual();
  const slugPortal = slugPortalPublico(colegioActual, profile?.colegio_id);
  const colegioId = profile?.colegio_id;
  const accessToken = session?.access_token;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [q, setQ] = useState("");
  const [cursoFilter, setCursoFilter] = useState("");
  const [estadoFilter, setEstadoFilter] = useState<FiltrosMatricula["estado"]>("pendientes");
  const [anioFilter, setAnioFilter] = useState<number | null>(null);
  const [approvingMatricula, setApprovingMatricula] = useState<Matricula | null>(null);
  const [selectedCursoId, setSelectedCursoId] = useState("");
  const [isPeriodosModalOpen, setIsPeriodosModalOpen] = useState(false);

  // Períodos de matrícula del establecimiento (con validación de permisos en servidor)
  const { data: periodosInfo } = useQuery({
    queryKey: ["periodos-matricula-admin", colegioId, accessToken],
    enabled: !!colegioId && !!accessToken,
    queryFn: () => getPeriodosMatricula({ data: { accessToken: accessToken! } }),
  });

  const canManagePeriodos = Boolean(periodosInfo?.canManage);
  const periodosList = periodosInfo?.periodos ?? [];
  const colegioSlug = periodosInfo?.colegioSlug ?? null;
  const hoyChile = periodosInfo?.hoyChile;
  const modoPortal = periodosInfo?.modoPortal ?? null;
  const mensajePortal = periodosInfo?.mensajePortal ?? null;
  const colegioActivo = periodosInfo?.colegioActivo ?? true;
  const hayMultiplesActivos = Boolean(periodosInfo?.hayMultiplesActivos);

  // Periodo activo (toma primero la lista del servidor y mantiene respaldo por consulta directa)
  const { data: periodoActivoDirecto } = useQuery({
    queryKey: ["periodo-activo", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("periodos_matricula")
        .select("*")
        .eq("colegio_id", colegioId!)
        .eq("activo", true)
        .order("anio", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const periodoActivo =
    periodosList.find((p) => p.activo) ?? periodoActivoDirecto ?? null;
  const vigenciaPeriodo = evaluarEstadoPeriodo(periodoActivo, hoyChile);
  const estadoEfectivoPortal =
    periodosInfo?.estadoRealPortal ?? vigenciaPeriodo;

  const togglePeriodoQuickMutation = useMutation({
    mutationFn: async ({ periodoId, activo }: { periodoId: string; activo: boolean }) => {
      if (!accessToken) throw new Error("Sesión no disponible");
      return await togglePeriodoMatricula({
        data: { accessToken, periodoId, activo },
      });
    },
    onSuccess: (_, vars) => {
      toast.success(
        vars.activo
          ? "Período de matrículas habilitado"
          : "Período de matrículas cerrado"
      );
      queryClient.invalidateQueries({ queryKey: ["periodos-matricula-admin"] });
      queryClient.invalidateQueries({ queryKey: ["periodo-activo"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar el estado del período");
    },
  });

  // Lista de cursos
  const { data: cursos = [] } = useQuery({
    queryKey: ["cursos-matricula", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cursos")
        .select("id, nombre, nivel")
        .eq("colegio_id", colegioId!)
        .order("nombre");
      if (error) throw error;
      return data || [];
    },
  });

  // Lista de matrículas
  const { data: matriculas = [], isLoading } = useQuery({
    queryKey: ["matriculas-list", colegioId, periodoActivo?.id],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("matriculas")
        .select(`
          *,
          cursos_postula:curso_postula_id(id, nombre, nivel),
          cursos_asignado:curso_asignado_id(id, nombre, nivel),
          periodos_matricula:periodo_id(id, anio, nombre)
        `)
        .eq("colegio_id", colegioId!)
        .order("numero_matricula", { nullsFirst: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return ((data || []) as unknown) as Matricula[];
    },
  });

  // Mutación para aprobar matrícula mediante función RPC
  const aprobarMutation = useMutation({
    mutationFn: async ({ matId, cursoId }: { matId: string; cursoId: string }) => {
      // El aprobador es el usuario de la sesión: lo determina la base de datos.
      const { data, error } = await supabase.rpc("aprobar_matricula", {
        p_matricula_id: matId,
        p_curso_id: cursoId,
      });
      if (error) throw error;
      return data as { numero_matricula?: number } | null;
    },
    onSuccess: (data) => {
      toast.success(`Matrícula oficializada con el N° ${data?.numero_matricula ?? ""}`);
      setApprovingMatricula(null);
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      queryClient.invalidateQueries({ queryKey: ["alumnos-all"] });
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "No se pudo oficializar la matrícula"));
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
    },
  });

  const [isNuevaModalOpen, setIsNuevaModalOpen] = useState(false);
  const [nuevaForm, setNuevaForm] = useState({
    estudiante_nombres: "",
    estudiante_apellidos: "",
    estudiante_rut: "",
    estudiante_fecha_nacimiento: "",
    estudiante_genero: "femenino",
    estudiante_direccion: "",
    estudiante_comuna: "",
    curso_id: "",
    es_pie: false,
    diagnostico_pie: "",
    prevision_salud: "FONASA",
    apoderado_titular_nombres: "",
    apoderado_titular_apellidos: "",
    apoderado_titular_rut: "",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "",
    apoderado_titular_email: "",
    aprobar_inmediato: false,
  });

  // Mutación: Crear Matrícula Presencial (Operadores/Secretaría/Docentes)
  const nuevaMatriculaMutation = useMutation({
    mutationFn: async () => {
      if (!colegioId) throw new Error("Colegio no identificado");
      if (!periodoActivo) throw new Error("No hay un período de matrícula activo configurado");
      const faltan = erroresParaGuardar(nuevaForm);
      if (faltan.length) throw new Error(faltan.join(". "));
      const oficializar = nuevaForm.aprobar_inmediato && permisos.aprobar;

      const cleanRutEst = nuevaForm.estudiante_rut.trim()
        ? formatRut(nuevaForm.estudiante_rut.trim())
        : null;
      const cleanRutApo = formatRut(nuevaForm.apoderado_titular_rut.trim());

      const { data: nuevaMat, error: insertError } = await supabase
        .from("matriculas")
        .insert({
          colegio_id: colegioId,
          periodo_id: periodoActivo.id,
          curso_postula_id: nuevaForm.curso_id,
          // Ficha presencial: queda en revisión; el curso definitivo lo fija la oficialización.
          estado: "en_revision" as MatriculaEstado,
          estudiante_nombres: nuevaForm.estudiante_nombres.trim(),
          estudiante_apellidos: nuevaForm.estudiante_apellidos.trim(),
          estudiante_rut: cleanRutEst,
          estudiante_fecha_nacimiento: nuevaForm.estudiante_fecha_nacimiento || null,
          estudiante_genero: nuevaForm.estudiante_genero,
          estudiante_direccion: nuevaForm.estudiante_direccion.trim() || null,
          estudiante_comuna: nuevaForm.estudiante_comuna.trim() || null,
          es_pie: nuevaForm.es_pie,
          diagnostico_pie: nuevaForm.es_pie ? nuevaForm.diagnostico_pie.trim() || null : null,
          prevision_salud: nuevaForm.prevision_salud,
          apoderado_titular_nombres: nuevaForm.apoderado_titular_nombres.trim(),
          apoderado_titular_apellidos: nuevaForm.apoderado_titular_apellidos.trim(),
          apoderado_titular_rut: cleanRutApo,
          apoderado_titular_parentesco: nuevaForm.apoderado_titular_parentesco,
          apoderado_titular_telefono: nuevaForm.apoderado_titular_telefono.trim(),
          apoderado_titular_email: nuevaForm.apoderado_titular_email.trim() || null,
        })
        .select()
        .single();

      if (insertError) throw insertError;

      if (oficializar) {
        // La ficha ya quedó guardada; si la oficialización falla, se informa sin perderla.
        const { data: aprobado, error: rpcError } = await supabase.rpc("aprobar_matricula", {
          p_matricula_id: nuevaMat.id,
          p_curso_id: nuevaForm.curso_id,
        });
        if (rpcError) {
          return {
            nuevaMat,
            aprobado: null,
            errorOficializar: mensajeErrorMatricula(rpcError, "No se pudo oficializar"),
          };
        }
        return { nuevaMat, aprobado, errorOficializar: null };
      }

      return { nuevaMat, aprobado: null, errorOficializar: null };
    },
    onSuccess: (data) => {
      if (data.errorOficializar) {
        toast.warning(
          `La ficha quedó guardada en revisión, pero no se oficializó: ${data.errorOficializar}`,
          { duration: 10000 },
        );
      } else if (data.aprobado) {
        toast.success(
          `Matrícula oficializada con el N° ${(data.aprobado as { numero_matricula?: number }).numero_matricula ?? ""}`
        );
      } else {
        toast.success("Ficha de matrícula presencial guardada en el sistema");
      }
      setIsNuevaModalOpen(false);
      setNuevaForm({
        estudiante_nombres: "",
        estudiante_apellidos: "",
        estudiante_rut: "",
        estudiante_fecha_nacimiento: "",
        estudiante_genero: "femenino",
        estudiante_direccion: "",
        estudiante_comuna: "",
        curso_id: "",
        es_pie: false,
        diagnostico_pie: "",
        prevision_salud: "FONASA",
        apoderado_titular_nombres: "",
        apoderado_titular_apellidos: "",
        apoderado_titular_rut: "",
        apoderado_titular_parentesco: "Madre",
        apoderado_titular_telefono: "",
        apoderado_titular_email: "",
        aprobar_inmediato: false,
      });
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      queryClient.invalidateQueries({ queryKey: ["alumnos-all"] });
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "Error al registrar matrícula presencial"));
    },
  });

  // Años disponibles (de los períodos de las fichas)
  const anios = useMemo(
    () =>
      [...new Set(matriculas.map((m) => m.periodos_matricula?.anio).filter((a): a is number => !!a))].sort(
        (a, b) => b - a,
      ),
    [matriculas],
  );

  // Filtrado: curso, año, estado (incluye «pendientes») y búsqueda por nombre o RUN
  const filtered = useMemo(
    () =>
      filtrarMatriculas(matriculas, {
        consulta: q,
        cursoId: cursoFilter,
        estado: estadoFilter,
        anio: anioFilter,
      }),
    [matriculas, estadoFilter, cursoFilter, anioFilter, q],
  );

  // Contadores estadísticos
  const stats = useMemo(() => {
    const total = matriculas.length;
    const aprobadas = matriculas.filter((m) => m.estado === "aprobada").length;
    const pendientes = matriculas.filter((m) => ESTADOS_PENDIENTES.includes(m.estado)).length;
    const observadas = matriculas.filter((m) => m.estado === "observada").length;
    return { total, aprobadas, pendientes, observadas };
  }, [matriculas]);

  // Exportar a CSV (compatible con Excel / SIGE)
  const exportarCSV = () => {
    if (matriculas.length === 0) {
      toast.error("No hay registros para exportar");
      return;
    }

    const headers = [
      "N_Matricula",
      "Estado",
      "Codigo_Seguimiento",
      "RUT_Estudiante",
      "Nombres",
      "Apellidos",
      "Fecha_Nacimiento",
      "Genero",
      "Curso_Asignado",
      "Apoderado_Titular",
      "RUT_Apoderado",
      "Telefono_Apoderado",
      "Email_Apoderado",
      "Direccion",
      "Comuna",
      "PIE",
      "Fecha_Aprobacion",
    ];

    const rows = filtered.map((m) => [
      m.numero_matricula || "",
      m.estado,
      m.codigo_seguimiento,
      m.estudiante_rut || "",
      `"${m.estudiante_nombres}"`,
      `"${m.estudiante_apellidos}"`,
      m.estudiante_fecha_nacimiento || "",
      m.estudiante_genero || "",
      `"${m.cursos_asignado?.nombre || m.cursos_postula?.nombre || ""}"`,
      `"${m.apoderado_titular_nombres} ${m.apoderado_titular_apellidos}"`,
      m.apoderado_titular_rut,
      m.apoderado_titular_telefono,
      m.apoderado_titular_email || "",
      `"${m.estudiante_direccion || ""}"`,
      m.estudiante_comuna || "",
      m.es_pie ? "SI" : "NO",
      m.fecha_aprobacion ? m.fecha_aprobacion.split("T")[0] : "",
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      [headers.join(";"), ...rows.map((e) => e.join(";"))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `libro_matricula_${periodoActivo?.anio || "2026"}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Libro de matrícula exportado exitosamente");
  };

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Libro Oficial de Matrícula"
        subtitle={`Gestión administrativa de matrículas · Periodo ${
          periodoActivo?.anio || "2026"
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setNuevaForm((prev) => ({
                  ...prev,
                  curso_id: cursos[0]?.id || "",
                }));
                setIsNuevaModalOpen(true);
              }}
            >
              <UserPlus className="w-4 h-4" />
              Nueva matrícula presencial
            </Button>
            <Button size="sm" variant="outline" onClick={exportarCSV}>
              <FileSpreadsheet className="w-4 h-4 text-success" />
              Exportar libro (Excel)
            </Button>
            {slugPortal && (
            <Link
              to="/c/$slug/matricula"
              params={{ slug: slugPortal }}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-muted-foreground shadow-sm transition-colors hover:bg-surface-2 hover:text-primary"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Portal público
            </Link>
            )}
          </div>
        }
      />

      {/* Banner de Estado Real del Período y Portal Público */}
      <div
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          estadoEfectivoPortal === "abierto"
            ? "bg-emerald-500/5 border-emerald-500/30"
            : estadoEfectivoPortal === "programado"
            ? "bg-blue-500/5 border-blue-500/30"
            : estadoEfectivoPortal === "mantenimiento" ||
              estadoEfectivoPortal === "colegio_inactivo"
            ? "bg-destructive/5 border-destructive/30"
            : estadoEfectivoPortal === "vencido"
            ? "bg-amber-500/10 border-amber-500/30"
            : "bg-surface border-border"
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              estadoEfectivoPortal === "abierto"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : estadoEfectivoPortal === "programado"
                ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                : estadoEfectivoPortal === "mantenimiento" ||
                  estadoEfectivoPortal === "colegio_inactivo"
                ? "bg-destructive/15 text-destructive"
                : estadoEfectivoPortal === "vencido"
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {estadoEfectivoPortal === "mantenimiento" ||
            estadoEfectivoPortal === "colegio_inactivo" ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <Calendar className="w-4 h-4" />
            )}
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-foreground">
                {periodoActivo ? periodoActivo.nombre : "Sin período de matrícula habilitado"}
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  estadoEfectivoPortal === "abierto"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                    : estadoEfectivoPortal === "programado"
                    ? "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30"
                    : estadoEfectivoPortal === "mantenimiento" ||
                      estadoEfectivoPortal === "colegio_inactivo"
                    ? "bg-destructive/15 text-destructive border-destructive/30"
                    : estadoEfectivoPortal === "vencido"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
                    : "bg-muted text-muted-foreground border-border"
                }`}
              >
                {estadoEfectivoPortal === "abierto"
                  ? "Portal público abierto"
                  : estadoEfectivoPortal === "programado"
                  ? "Programado"
                  : estadoEfectivoPortal === "vencido"
                  ? "Plazo vencido"
                  : estadoEfectivoPortal === "mantenimiento"
                  ? "Portal en mantenimiento"
                  : estadoEfectivoPortal === "colegio_inactivo"
                  ? "Establecimiento inactivo"
                  : "Cerrado"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {estadoEfectivoPortal === "mantenimiento" ? (
                <>
                  El portal público global está en <strong>modo mantenimiento</strong>
                  {mensajePortal ? `: ${mensajePortal}` : "."} Las familias no pueden enviar
                  postulaciones hasta que se reactive el portal.
                </>
              ) : !colegioActivo ? (
                "El establecimiento figura inactivo; el portal público no acepta postulaciones."
              ) : periodoActivo ? (
                <>
                  Desde <strong>{formatearFechaCL(periodoActivo.fecha_inicio)}</strong> hasta{" "}
                  <strong>{formatearFechaCL(periodoActivo.fecha_fin)}</strong> (hora Chile)
                  {vigenciaPeriodo === "vencido" &&
                    " · La fecha de cierre ya pasó; el portal público bloquea nuevas postulaciones."}
                  {vigenciaPeriodo === "programado" &&
                    " · El portal público se abrirá automáticamente en la fecha de inicio."}
                </>
              ) : (
                "El portal público de matrículas está cerrado para las familias hasta que habilites un período."
              )}
              {hayMultiplesActivos && (
                <span className="block text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                  Atención: hay más de un período marcado como activo. Edita o reactiva el período deseado para unificar.
                </span>
              )}
            </p>
          </div>
        </div>

        {canManagePeriodos && (
          <div className="flex items-center gap-2 shrink-0">
            {periodoActivo && (
              <button
                type="button"
                disabled={togglePeriodoQuickMutation.isPending}
                onClick={() =>
                  togglePeriodoQuickMutation.mutate({
                    periodoId: periodoActivo.id,
                    activo: false,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 transition-colors"
              >
                <Power className="w-3.5 h-3.5" />
                Cerrar Matrículas
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsPeriodosModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border hover:bg-surface-2 text-foreground shadow-sm transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5 text-primary" />
              {periodoActivo ? "Configurar Períodos" : "Habilitar Matrículas"}
            </button>
          </div>
        )}
      </div>

      {/* Indicadores del período */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={CheckCircle2} label="Matriculados oficiales" value={stats.aprobadas}
          description="Con número correlativo asignado" tono="exito" />
        <StatCard icon={Clock} label="Pendientes" value={stats.pendientes}
          description="Por verificar u oficializar" tono={stats.pendientes ? "info" : "neutral"}
          interpretacion={stats.pendientes ? "Revisar en el listado" : "Sin solicitudes pendientes"} />
        <StatCard icon={AlertTriangle} label="Observadas o con documentos" value={stats.observadas}
          description="Requieren regularización" tono={stats.observadas ? "advertencia" : "exito"}
          interpretacion={stats.observadas ? "Contactar a las familias" : "Sin observaciones"} />
        <StatCard icon={Users} label="Fichas registradas" value={stats.total}
          description="En el período escolar activo" tono="primario" />
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por nombre, RUN (con o sin puntos), apoderado o código…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-surface border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <select
          value={cursoFilter}
          onChange={(e) => setCursoFilter(e.target.value)}
          className="bg-surface border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">Todos los cursos</option>
          {cursos.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>

        <select
          aria-label="Año escolar"
          value={anioFilter ?? ""}
          onChange={(e) => setAnioFilter(e.target.value ? Number(e.target.value) : null)}
          className="bg-surface border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">Todos los años</option>
          {anios.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          aria-label="Estado"
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value as FiltrosMatricula["estado"])}
          className="bg-surface border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="pendientes">Pendientes (sin oficializar)</option>
          <option value="todas">Todos los estados</option>
          <option value="solicitada">Pendiente (nueva)</option>
          <option value="en_revision">En revisión</option>
          <option value="observada">Observada</option>
          <option value="verificada">Verificada</option>
          <option value="aprobada">Matriculada</option>
          <option value="rechazada">Rechazada</option>
          <option value="retirada">Retirada</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFichaVista({ m: null, anio: periodoActivo?.anio ?? anioFilter })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border hover:bg-surface-2 text-foreground"
        >
          <Printer className="w-3.5 h-3.5 text-primary" /> Ficha en blanco
        </button>
        {permisos.delegar && colegioId && (
          <button
            type="button"
            onClick={() => setVerAprobadores(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border hover:bg-surface-2 text-foreground"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-primary" /> Autorizaciones para oficializar
          </button>
        )}
        {!permisos.aprobar && (
          <span className="text-[11px] text-muted-foreground">
            Puedes revisar y gestionar fichas; oficializar corresponde a Administración, Dirección o a quien ellas autoricen.
          </span>
        )}
      </div>

      {/* Tabla del Libro de Matrícula */}
      <div>
        {isLoading ? (
          <Cargando texto="Cargando libro de matrícula…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No se encontraron registros de matrícula"
            description="Las nuevas solicitudes ingresadas por los apoderados aparecerán aquí para su validación."
          />
        ) : (
          <DataTable<Matricula>
            filas={filtered}
            claveFila={(m) => m.id}
            columnas={[
              {
                id: "estudiante",
                encabezado: "Estudiante",
                movil: "principal",
                celda: (m) => (
                  <span className="font-semibold text-foreground">
                    {[m.estudiante_apellidos, m.estudiante_nombres].filter(Boolean).join(", ") || "—"}
                    {m.es_pie && (
                      <span className="ml-1.5 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                        PIE
                      </span>
                    )}
                  </span>
                ),
              },
              {
                id: "numero",
                encabezado: "N° mat.",
                className: "font-mono font-bold text-primary md:w-20",
                celda: (m) => (m.numero_matricula ? `#${m.numero_matricula}` : "—"),
              },
              {
                id: "rut",
                encabezado: "RUT / IPE",
                className: "font-mono text-xs text-muted-foreground",
                celda: (m) => m.estudiante_rut || "Sin RUT",
              },
              {
                id: "curso",
                encabezado: "Curso",
                celda: (m) => m.cursos_asignado?.nombre || m.cursos_postula?.nombre || "Sin asignar",
              },
              {
                id: "apoderado",
                encabezado: "Apoderado titular",
                celda: (m) => (
                  <span>
                    <span className="block font-medium text-foreground">
                      {[m.apoderado_titular_nombres, m.apoderado_titular_apellidos].filter(Boolean).join(" ") || "—"}
                    </span>
                    {m.apoderado_titular_telefono && (
                      <span className="block text-[11px] text-muted-foreground">{m.apoderado_titular_telefono}</span>
                    )}
                  </span>
                ),
              },
              {
                id: "codigo",
                encabezado: "Código",
                movil: "oculto",
                className: "font-mono text-[11px] text-muted-foreground",
                celda: (m) => m.codigo_seguimiento || "—",
              },
              {
                id: "estado",
                encabezado: "Estado",
                celda: (m) => {
                  const estStyle = ESTADO_BADGE[m.estado] || ESTADO_BADGE.solicitada;
                  return (
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${estStyle.bg} ${estStyle.text} ${estStyle.border}`}>
                      {estStyle.label}
                    </span>
                  );
                },
              },
              {
                id: "acciones",
                encabezado: "Acciones",
                className: "md:text-right",
                celda: (m) => (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {permisos.aprobar && sePuedeOficializar(m.estado) && (
                      <button
                        onClick={() => {
                          setApprovingMatricula(m);
                          setSelectedCursoId(m.curso_asignado_id || m.curso_postula_id || cursos[0]?.id || "");
                        }}
                        title="Aprobar y oficializar"
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-success/10 px-2.5 py-1 text-[11px] font-semibold text-success transition-colors hover:bg-success/20"
                      >
                        <Check className="h-3.5 w-3.5" /> Oficializar
                      </button>
                    )}
                    <button
                      onClick={() => setFichaVista({ m, anio: m.periodos_matricula?.anio ?? null })}
                      title="Vista previa, imprimir o descargar PDF"
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-surface-3 hover:text-primary"
                    >
                      <Printer className="h-3.5 w-3.5" /> Ficha
                    </button>
                    <Link
                      to="/matricula/$id"
                      params={{ id: m.id }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-surface-3 hover:text-primary"
                    >
                      <Eye className="h-3.5 w-3.5" /> Ver ficha
                    </Link>
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      {/* Modal: Confirmación de Aprobación */}
      {approvingMatricula && (
        <Dialog open onOpenChange={(abierto) => { if (!abierto) setApprovingMatricula(null); }}>
        <DialogContent ocultarCerrar aria-describedby={undefined} className="bg-surface border border-border rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <DialogTitle asChild><h3 className="font-bold text-base text-foreground flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-success" /> Aprobar y oficializar matrícula
              </h3></DialogTitle>
              <button
                aria-label="Cerrar"
                onClick={() => setApprovingMatricula(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Estás a punto de aprobar la matrícula de{" "}
              <strong className="text-foreground">
                {approvingMatricula.estudiante_nombres} {approvingMatricula.estudiante_apellidos}
              </strong>
              . Antes de oficializar se verifica la ficha (RUN, duplicados, año, curso, cupo y datos
              obligatorios). Si está correcta, se asigna el siguiente número correlativo y el
              estudiante se incorpora a la nómina del curso sin duplicarse.
            </p>
            {(() => {
              const v = leerVerificacion(approvingMatricula.verificacion);
              return v && !v.ok ? (
                <ul className="space-y-1 text-[11px] text-destructive">
                  {v.errores.map((h, i) => (
                    <li key={i}>• {h.mensaje}</li>
                  ))}
                </ul>
              ) : null;
            })()}

            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Curso Definitivo Asignado *
              </label>
              <select
                value={selectedCursoId}
                onChange={(e) => setSelectedCursoId(e.target.value)}
                className="w-full px-3 py-2 bg-surface-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-ring font-medium"
              >
                {cursos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.nivel || "General"})
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-3 border-t border-border flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApprovingMatricula(null)}
                className="px-4 py-2 bg-surface-2 hover:bg-surface-3 rounded-lg text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={aprobarMutation.isPending || !selectedCursoId}
                onClick={() =>
                  aprobarMutation.mutate({
                    matId: approvingMatricula.id,
                    cursoId: selectedCursoId,
                  })
                }
                className="px-4 py-2 bg-success hover:bg-success text-success-foreground rounded-lg text-xs font-semibold shadow-sm disabled:opacity-50 flex items-center gap-1.5"
              >
                {aprobarMutation.isPending ? "Oficializando…" : "Oficializar"}
              </button>
            </div>
          </DialogContent>
      </Dialog>
    )}
      {/* MODAL: Nueva Matrícula Presencial (Operadores / Secretaría) */}
      {isNuevaModalOpen && (
        <Dialog open onOpenChange={(abierto) => { if (!abierto) setIsNuevaModalOpen(false); }}>
        <DialogContent ocultarCerrar aria-describedby={undefined} className="bg-surface border border-border rounded-2xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <DialogTitle asChild><h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-primary" />
                  Nueva Matrícula Presencial (Secretaría / Establecimiento)
                </h3></DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Inscripción asistida para apoderados atendidos presencialmente en el colegio.
                </p>
              </div>
              <button
                aria-label="Cerrar"
                onClick={() => setIsNuevaModalOpen(false)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                nuevaMatriculaMutation.mutate();
              }}
              className="space-y-5"
            >
              {/* Sección 1: Estudiante */}
              <div className="space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  1. Antecedentes del Estudiante
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Nombres del estudiante *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Lucas Andrés"
                      value={nuevaForm.estudiante_nombres}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_nombres: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Apellidos *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Silva Morales"
                      value={nuevaForm.estudiante_apellidos}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_apellidos: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1 flex items-center justify-between">
                      <span>RUN o IPE del estudiante</span>
                      {nuevaForm.estudiante_rut && validateRut(nuevaForm.estudiante_rut) && (
                        <span className="text-[10px] text-success font-bold">RUT Válido ✓</span>
                      )}
                      {nuevaForm.estudiante_rut && !validateRut(nuevaForm.estudiante_rut) && nuevaForm.estudiante_rut.length >= 7 && (
                        <span className="text-[10px] text-warning font-medium">RUN no verificado / IPE</span>
                      )}
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. 24.567.890-1"
                      value={nuevaForm.estudiante_rut}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_rut: e.target.value })
                      }
                      onBlur={() => {
                        if (nuevaForm.estudiante_rut.trim()) {
                          setNuevaForm((prev) => ({
                            ...prev,
                            estudiante_rut: formatRut(prev.estudiante_rut),
                          }));
                        }
                      }}
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Fecha de Nacimiento
                    </label>
                    <input
                      type="date"
                      value={nuevaForm.estudiante_fecha_nacimiento}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          estudiante_fecha_nacimiento: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Sexo / Género
                    </label>
                    <select
                      value={nuevaForm.estudiante_genero}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_genero: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="femenino">Femenino</option>
                      <option value="masculino">Masculino</option>
                      <option value="otro">Otro</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Comuna
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. La Florida"
                      value={nuevaForm.estudiante_comuna}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_comuna: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-foreground mb-1">
                      Dirección de Domicilio
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Pasaje Las Rosas 450"
                      value={nuevaForm.estudiante_direccion}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, estudiante_direccion: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              </div>

              {/* Sección 2: Curso y Salud */}
              <div className="space-y-3 pt-2 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  2. Asignación de Curso y Salud
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Curso a Inscribir *
                    </label>
                    <select
                      required
                      value={nuevaForm.curso_id}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, curso_id: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">Selecciona curso</option>
                      {cursos.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre} ({c.nivel || "General"})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Previsión de Salud
                    </label>
                    <select
                      value={nuevaForm.prevision_salud}
                      onChange={(e) =>
                        setNuevaForm({ ...nuevaForm, prevision_salud: e.target.value })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="FONASA">FONASA</option>
                      <option value="ISAPRE">ISAPRE</option>
                      <option value="DIPRECA / CAPREDENA">DIPRECA / CAPREDENA</option>
                      <option value="Particular / Ninguna">Particular / Ninguna</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer p-2.5 bg-primary/5 border border-primary/20 rounded-lg">
                      <input
                        type="checkbox"
                        checked={nuevaForm.es_pie}
                        onChange={(e) =>
                          setNuevaForm({ ...nuevaForm, es_pie: e.target.checked })
                        }
                        className="rounded border-primary text-primary focus:ring-primary"
                      />
                      <span className="text-xs font-semibold text-foreground">
                        Pertenece a Programa de Integración Escolar (PIE)
                      </span>
                    </label>

                    {nuevaForm.es_pie && (
                      <input
                        type="text"
                        placeholder="Diagnóstico PIE (Ej. TEA, TDAH, TEL...)"
                        value={nuevaForm.diagnostico_pie}
                        onChange={(e) =>
                          setNuevaForm({ ...nuevaForm, diagnostico_pie: e.target.value })
                        }
                        className="w-full bg-surface-2 border border-primary/30 rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Sección 3: Apoderado Titular */}
              <div className="space-y-3 pt-2 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  3. Datos del Apoderado Titular
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Nombres del Apoderado *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Marcela Elena"
                      value={nuevaForm.apoderado_titular_nombres}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_nombres: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Apellidos del Apoderado *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Morales Vargas"
                      value={nuevaForm.apoderado_titular_apellidos}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_apellidos: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1 flex items-center justify-between">
                      <span>RUN del Apoderado *</span>
                      {nuevaForm.apoderado_titular_rut && validateRut(nuevaForm.apoderado_titular_rut) && (
                        <span className="text-[10px] text-success font-bold">RUT Válido ✓</span>
                      )}
                      {nuevaForm.apoderado_titular_rut && !validateRut(nuevaForm.apoderado_titular_rut) && nuevaForm.apoderado_titular_rut.length >= 7 && (
                        <span className="text-[10px] text-destructive font-bold">RUN Inválido</span>
                      )}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. 15.678.901-2"
                      value={nuevaForm.apoderado_titular_rut}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_rut: e.target.value,
                        })
                      }
                      onBlur={() => {
                        if (nuevaForm.apoderado_titular_rut.trim()) {
                          setNuevaForm((prev) => ({
                            ...prev,
                            apoderado_titular_rut: formatRut(prev.apoderado_titular_rut),
                          }));
                        }
                      }}
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Parentesco
                    </label>
                    <select
                      value={nuevaForm.apoderado_titular_parentesco}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_parentesco: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="Madre">Madre</option>
                      <option value="Padre">Padre</option>
                      <option value="Abuelo/a">Abuelo/a</option>
                      <option value="Tutor Legal">Tutor Legal</option>
                      <option value="Otro">Otro</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Teléfono Móvil (WhatsApp) *
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="Ej. +56 9 8765 4321"
                      value={nuevaForm.apoderado_titular_telefono}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_telefono: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      Correo Electrónico
                    </label>
                    <input
                      type="email"
                      placeholder="Ej. apoderado@correo.com"
                      value={nuevaForm.apoderado_titular_email}
                      onChange={(e) =>
                        setNuevaForm({
                          ...nuevaForm,
                          apoderado_titular_email: e.target.value,
                        })
                      }
                      className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              </div>

              {/* Observaciones que impedirán oficializar (aviso previo; la base de datos vuelve a verificar) */}
              {(() => {
                const obs = observacionesParaOficializar(nuevaForm, new Date().toISOString().slice(0, 10));
                return obs.length > 0 ? (
                  <div className="p-3 bg-warning/10 border border-warning/30 rounded-xl text-[11px] text-foreground space-y-0.5">
                    <p className="font-semibold text-warning">Antes de oficializar habrá que corregir:</p>
                    {obs.map((o) => (
                      <p key={o}>• {o}</p>
                    ))}
                  </div>
                ) : null;
              })()}

              {/* Opción de oficialización inmediata (solo quien puede oficializar) */}
              {permisos.aprobar && (
              <div className="p-3.5 bg-success/10 border border-success/30 rounded-xl">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={nuevaForm.aprobar_inmediato}
                    onChange={(e) =>
                      setNuevaForm({
                        ...nuevaForm,
                        aprobar_inmediato: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-success text-success focus:ring-success w-4 h-4"
                  />
                  <div>
                    <span className="text-xs font-bold text-success block">
                      Aprobar e Inscribir de Inmediato en el Libro Oficial
                    </span>
                    <span className="text-[11px] text-muted-foreground block mt-0.5">
                      Verifica la ficha y, si no tiene errores, asigna el siguiente N° correlativo
                      e incorpora al estudiante a la nómina del curso. Si hay errores, la ficha
                      queda guardada en revisión.
                    </span>
                  </div>
                </label>
              </div>
              )}

              {/* Botones de Acción */}
              <div className="pt-2 border-t border-border flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsNuevaModalOpen(false)}
                  className="px-4 py-2 bg-surface-2 hover:bg-surface-3 rounded-lg text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={nuevaMatriculaMutation.isPending}
                  className="px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-lg text-xs shadow-md transition-all disabled:opacity-50 flex items-center gap-2"
                >
                  {nuevaMatriculaMutation.isPending ? (
                    "Guardando matrícula…"
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      {nuevaForm.aprobar_inmediato && permisos.aprobar
                        ? "Guardar y oficializar"
                        : "Guardar Solicitud"}
                    </>
                  )}
                </button>
              </div>
            </form>
          </DialogContent>
      </Dialog>
    )}
      {fichaVista && (
        <FichaMatriculaVista
          matricula={fichaVista.m}
          anio={fichaVista.anio}
          onClose={() => setFichaVista(null)}
        />
      )}
      {verAprobadores && colegioId && (
        <AprobadoresDialog colegioId={colegioId} onClose={() => setVerAprobadores(false)} />
      )}
      {accessToken && (
        <PeriodosMatriculaDialog
          open={isPeriodosModalOpen}
          onClose={() => setIsPeriodosModalOpen(false)}
          accessToken={accessToken}
          periodos={periodosList}
          hoyChile={hoyChile}
        />
      )}
    </div>
  );
}
