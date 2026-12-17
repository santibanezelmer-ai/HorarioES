import { createFileRoute, Link, useNavigate, Outlet, useChildMatches } from "@tanstack/react-router";
import { useCursosVisibles } from "@/lib/use-cursos-visibles";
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
  FileText,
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
import { exportarFichaMatriculaPDF } from "@/lib/ficha-matricula-pdf";
import type { Matricula, MatriculaEstado } from "@/lib/matricula.types";
import {
  calcularEdadDesdeFecha,
  empaquetarObservacionesConFicha,
  construirOpcionesCursoMatricula,
  crearFichaExtendidaVacia,
  etiquetaEstadoTramite,
  extraerFichaExtendida,
  limpiarFichaParaGuardar,
  resolverCursoSeleccionado,
  resumirSaludLegado,
  resumirViveCon,
  type FichaMatriculaExtendida,
} from "@/lib/ficha-matricula-datos";
import {
  BloqueProgenitor,
  SeccionAcademica,
  SeccionAutorizaciones,
  SeccionPersonasAutorizadas,
  SeccionSaludDetallada,
  SeccionSocioeconomica,
} from "@/components/FichaMatriculaSecciones";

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
  // «Todos los estados» por defecto, como en la versión de LeonYaM: «Exportar libro (Excel)» exporta
  // lo que muestra la lista, y el Libro de Matrícula debe salir completo salvo que se filtre.
  const [estadoFilter, setEstadoFilter] = useState<FiltrosMatricula["estado"]>("todas");
  const [anioFilter, setAnioFilter] = useState<number | null>(null);
  const [approvingMatricula, setApprovingMatricula] = useState<Matricula | null>(null);
  const [selectedCursoId, setSelectedCursoId] = useState("");
  const [isPeriodosModalOpen, setIsPeriodosModalOpen] = useState(false);

  // Períodos de matrícula del establecimiento (con validación de permisos en servidor)
  // La clave usa el usuario, no el token: al renovarse el token (cada hora) no se repite la consulta.
  const { data: periodosInfo, isError: errorPeriodos } = useQuery({
    queryKey: ["periodos-matricula-admin", colegioId, session?.user?.id],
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
  // Respaldo: solo se consulta si el servidor falló o no informó un período activo
  // (antes se pedía siempre, en paralelo, aunque no se usara).
  const necesitaRespaldoPeriodo =
    errorPeriodos || (periodosInfo !== undefined && !(periodosInfo.periodos ?? []).some((p) => p.activo));
  const { data: periodoActivoDirecto } = useQuery({
    queryKey: ["periodo-activo", colegioId],
    enabled: !!colegioId && necesitaRespaldoPeriodo,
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
  // Misma consulta que otras pantallas (clave compartida): se pide una sola vez por colegio
  const { data: cursos = [] } = useCursosVisibles();

  const opcionesCursoMatricula = useMemo(
    () => construirOpcionesCursoMatricula(cursos),
    [cursos]
  );

  // Lista de matrículas
  const { data: matriculas = [], isLoading } = useQuery({
    // Sin el período en la clave: la consulta no filtra por período y, al cargarse este,
    // el cambio de clave descargaba el libro completo por segunda vez.
    queryKey: ["matriculas-list", colegioId],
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
      queryClient.invalidateQueries({ queryKey: ["alumnos-min"] });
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
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "",
    estudiante_comuna: "",
    curso_id: "",
    colegio_procedencia: "",
    repite_grado: false,
    prioritario_preferente: false,
    es_pie: false,
    diagnostico_pie: "",
    prevision_salud: "FONASA",
    apoderado_titular_nombres: "",
    apoderado_titular_apellidos: "",
    apoderado_titular_rut: "",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "",
    apoderado_titular_email: "",
    apoderado_titular_direccion: "",
    apoderado_titular_nivel_estudios: "Educación Media Completa",
    apoderado_titular_ocupacion: "",
    apoderado_suplente_nombres: "",
    apoderado_suplente_rut: "",
    apoderado_suplente_telefono: "",
    observaciones_apoderado: "",
    // Marcada por defecto (LeonYaM); solo tiene efecto para quien puede oficializar.
    aprobar_inmediato: true,
  });
  const [nuevaFicha, setNuevaFicha] = useState<FichaMatriculaExtendida>(() =>
    crearFichaExtendidaVacia(2026)
  );

  const copiarProgenitorPresencial = (rol: "Madre" | "Padre") => {
    const src = rol === "Madre" ? nuevaFicha.madre : nuevaFicha.padre;
    const partes = src.nombre_completo.trim().split(/\s+/).filter(Boolean);
    const nombres = partes.length > 2 ? partes.slice(0, 2).join(" ") : partes[0] || "";
    const apellidos = partes.length > 2 ? partes.slice(2).join(" ") : partes.slice(1).join(" ");
    setNuevaForm((prev) => ({
      ...prev,
      apoderado_titular_nombres: nombres || prev.apoderado_titular_nombres,
      apoderado_titular_apellidos: apellidos || prev.apoderado_titular_apellidos,
      apoderado_titular_rut: src.rut || prev.apoderado_titular_rut,
      apoderado_titular_parentesco: rol,
      apoderado_titular_telefono: src.telefono || prev.apoderado_titular_telefono,
      apoderado_titular_email: src.correo || prev.apoderado_titular_email,
      apoderado_titular_direccion: src.direccion || prev.apoderado_titular_direccion,
      apoderado_titular_nivel_estudios:
        src.nivel_educacional || prev.apoderado_titular_nivel_estudios,
      apoderado_titular_ocupacion: src.profesion_oficio || prev.apoderado_titular_ocupacion,
    }));
    if (src.nombre_completo.trim()) {
      setNuevaFicha((prev) => ({ ...prev, nombre_apoderado_firma: src.nombre_completo.trim() }));
    }
    toast.success(`Datos de ${rol} copiados al Apoderado Titular`);
  };

  // Mutación: Crear Matrícula Presencial (Operadores/Secretaría/Docentes)
  const nuevaMatriculaMutation = useMutation({
    mutationFn: async () => {
      if (!colegioId) throw new Error("Colegio no identificado");
      if (!periodoActivo) throw new Error("No hay un período de matrícula activo configurado");
      const faltan = erroresParaGuardar(nuevaForm);
      if (nuevaFicha.opta_religion === "") {
        faltan.push("Indica si el estudiante optará a clases de religión (Sí o No)");
      }
      if (faltan.length) throw new Error(faltan.join(". "));
      const oficializar = nuevaForm.aprobar_inmediato && permisos.aprobar;

      const cleanRutEst = nuevaForm.estudiante_rut.trim()
        ? formatRut(nuevaForm.estudiante_rut.trim())
        : null;
      const cleanRutApo = formatRut(nuevaForm.apoderado_titular_rut.trim());
      const cleanRutSup = nuevaForm.apoderado_suplente_rut.trim()
        ? formatRut(nuevaForm.apoderado_suplente_rut.trim())
        : null;

      const { cursoId: cursoDbId, label: cursoLabel } = resolverCursoSeleccionado(
        nuevaForm.curso_id,
        opcionesCursoMatricula
      );
      const puedeAprobarInmediato = Boolean(oficializar && cursoDbId);

      const fichaFinal = limpiarFichaParaGuardar({
        ...nuevaFicha,
        curso_postula_nombre: cursoLabel || nuevaFicha.curso_postula_nombre,
        estudiante_edad:
          nuevaFicha.estudiante_edad.trim() ||
          calcularEdadDesdeFecha(nuevaForm.estudiante_fecha_nacimiento),
        nombre_apoderado_firma:
          nuevaFicha.nombre_apoderado_firma.trim() ||
          `${nuevaForm.apoderado_titular_nombres} ${nuevaForm.apoderado_titular_apellidos}`.trim(),
      });

      const basePayload = {
        colegio_id: colegioId,
        periodo_id: periodoActivo.id,
        curso_postula_id: cursoDbId,
        // Como en la versión de LeonYaM: «en revisión» si se va a oficializar de inmediato, si no
        // «solicitada». El curso asignado lo fija la oficialización (no se envía al insertar).
        estado: puedeAprobarInmediato
          ? ("en_revision" as MatriculaEstado)
          : ("solicitada" as MatriculaEstado),
        estudiante_nombres: nuevaForm.estudiante_nombres.trim(),
        estudiante_apellidos: nuevaForm.estudiante_apellidos.trim(),
        estudiante_rut: cleanRutEst,
        estudiante_fecha_nacimiento: nuevaForm.estudiante_fecha_nacimiento || null,
        estudiante_genero: nuevaForm.estudiante_genero,
        estudiante_nacionalidad: nuevaForm.estudiante_nacionalidad.trim() || "Chilena",
        estudiante_direccion: nuevaForm.estudiante_direccion.trim() || null,
        estudiante_comuna: nuevaForm.estudiante_comuna.trim() || null,
        estudiante_vive_con:
          fichaFinal.vive_con_opciones.length > 0
            ? resumirViveCon(fichaFinal.vive_con_opciones, fichaFinal.vive_con_otro)
            : null,
        colegio_procedencia: nuevaForm.colegio_procedencia.trim() || null,
        repite_grado: nuevaForm.repite_grado,
        prioritario_preferente: nuevaForm.prioritario_preferente,
        es_pie: nuevaForm.es_pie,
        diagnostico_pie: nuevaForm.es_pie ? nuevaForm.diagnostico_pie.trim() || null : null,
        prevision_salud: nuevaForm.prevision_salud,
        alergias_enfermedades: resumirSaludLegado(fichaFinal) || null,
        medicamentos: fichaFinal.toma_medicamento
          ? fichaFinal.detalle_medicamento.trim() || "Sí"
          : null,
        apoderado_titular_nombres: nuevaForm.apoderado_titular_nombres.trim(),
        apoderado_titular_apellidos: nuevaForm.apoderado_titular_apellidos.trim(),
        apoderado_titular_rut: cleanRutApo,
        apoderado_titular_parentesco: nuevaForm.apoderado_titular_parentesco,
        apoderado_titular_telefono: nuevaForm.apoderado_titular_telefono.trim(),
        apoderado_titular_email: nuevaForm.apoderado_titular_email.trim() || null,
        apoderado_titular_direccion: nuevaForm.apoderado_titular_direccion.trim() || null,
        apoderado_titular_nivel_estudios: nuevaForm.apoderado_titular_nivel_estudios || null,
        apoderado_titular_ocupacion: nuevaForm.apoderado_titular_ocupacion.trim() || null,
        apoderado_suplente_nombres: nuevaForm.apoderado_suplente_nombres.trim() || null,
        apoderado_suplente_rut: cleanRutSup,
        apoderado_suplente_telefono: nuevaForm.apoderado_suplente_telefono.trim() || null,
        observaciones_apoderado: nuevaForm.observaciones_apoderado.trim() || null,
      };

      // Los antecedentes de la Ficha Admisión se guardan en `datos_ficha` (una sola fuente).
      // Compatibilidad (LeonYaM): si la base aún no tiene esa columna, se reintenta con la ficha
      // embebida en `observaciones_apoderado`.
      let nuevaMat: { id: string } | null = null;
      const intentoConFicha = await supabase
        .from("matriculas")
        .insert({ ...basePayload, datos_ficha: fichaFinal })
        .select()
        .single();
      if (intentoConFicha.error) {
        const msg = intentoConFicha.error.message || "";
        if (msg.includes("datos_ficha") || intentoConFicha.error.code === "PGRST204") {
          const fallback = await supabase
            .from("matriculas")
            .insert({
              ...basePayload,
              observaciones_apoderado: empaquetarObservacionesConFicha(
                nuevaForm.observaciones_apoderado,
                fichaFinal,
              ),
            })
            .select()
            .single();
          if (fallback.error) throw fallback.error;
          nuevaMat = fallback.data;
        } else {
          throw intentoConFicha.error;
        }
      } else {
        nuevaMat = intentoConFicha.data;
      }
      if (!nuevaMat) throw new Error("No se pudo registrar la ficha");

      if (puedeAprobarInmediato && cursoDbId) {
        // La ficha ya quedó guardada; si la oficialización falla, se informa sin perderla.
        const { data: aprobado, error: rpcError } = await supabase.rpc("aprobar_matricula", {
          p_matricula_id: nuevaMat.id,
          p_curso_id: cursoDbId,
        });
        if (rpcError) {
          return {
            nuevaMat,
            aprobado: null,
            errorOficializar: mensajeErrorMatricula(rpcError, "No se pudo oficializar"),
            pendienteCurso: false,
            cursoLabel,
          };
        }
        return { nuevaMat, aprobado, errorOficializar: null, pendienteCurso: false, cursoLabel };
      }

      return {
        nuevaMat,
        aprobado: null,
        errorOficializar: null,
        // Se pidió oficializar, pero el curso elegido aún no existe en el establecimiento.
        pendienteCurso: Boolean(oficializar && !cursoDbId),
        cursoLabel,
      };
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
      } else if (data.pendienteCurso) {
        toast.success(
          `Ficha guardada para ${data.cursoLabel || "el curso elegido"}. Crea el curso en el establecimiento para aprobar y oficializar.`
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
        estudiante_nacionalidad: "Chilena",
        estudiante_direccion: "",
        estudiante_comuna: "",
        curso_id: "",
        colegio_procedencia: "",
        repite_grado: false,
        prioritario_preferente: false,
        es_pie: false,
        diagnostico_pie: "",
        prevision_salud: "FONASA",
        apoderado_titular_nombres: "",
        apoderado_titular_apellidos: "",
        apoderado_titular_rut: "",
        apoderado_titular_parentesco: "Madre",
        apoderado_titular_telefono: "",
        apoderado_titular_email: "",
        apoderado_titular_direccion: "",
        apoderado_titular_nivel_estudios: "Educación Media Completa",
        apoderado_titular_ocupacion: "",
        apoderado_suplente_nombres: "",
        apoderado_suplente_rut: "",
        apoderado_suplente_telefono: "",
        observaciones_apoderado: "",
        aprobar_inmediato: true,
      });
      setNuevaFicha(crearFichaExtendidaVacia(periodoActivo?.anio || 2026));
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      queryClient.invalidateQueries({ queryKey: ["alumnos-all"] });
      queryClient.invalidateQueries({ queryKey: ["alumnos-min"] });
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
      "Edad",
      "Genero",
      "Nacionalidad",
      "Fono_Contacto",
      "Direccion",
      "Comuna",
      "Curso_Asignado",
      "Establecimiento_Procedencia",
      "Anio_Ingreso",
      "Estudiante_Nuevo",
      "Repite_Curso",
      "Curso_Repetido",
      "PIE",
      "Diagnostico_PIE",
      "Entrega_Carpeta_PIE",
      "Credencial_Discapacidad",
      "Prevision_Salud",
      "Alergias",
      "Medicamentos",
      "Enfermedad_Cronica",
      "Diagnostico_Medico",
      "Impedimento_Ed_Fisica",
      "Movilizacion_Rural",
      "Sector_Movilizacion",
      "Ascendencia_Indigena",
      "Pueblo_Indigena",
      "Certificado_Calidad_Indigena",
      "Proceso_Judicial_Vigente",
      "Retiro_Termino_Jornada",
      "Vive_Con",
      "Modalidad_Almuerzo",
      "Personas_Autorizadas_Retiro",
      "Madre_Nombre",
      "Madre_RUT",
      "Madre_Telefono",
      "Madre_Correo",
      "Padre_Nombre",
      "Padre_RUT",
      "Padre_Telefono",
      "Padre_Correo",
      "Apoderado_Titular",
      "RUT_Apoderado",
      "Telefono_Apoderado",
      "Email_Apoderado",
      "Autoriza_Fotos_Videos",
      "Autoriza_Salidas_Pedagogicas",
      "Autoriza_Vacunacion_CESFAM",
      "Autoriza_Evaluacion_Especialista",
      "Adhesion_PEI_RICE_SAE",
      "Opta_Religion",
      "Fecha_Aprobacion",
    ];

    const qEsc = (val: string | null | undefined) =>
      `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = filtered.map((m) => {
      const { ficha } = extraerFichaExtendida(m);
      const autorizadasTxt = ficha.personas_autorizadas_retiro
        .filter((p) => p.nombre.trim() || p.telefono.trim())
        .map((p) => `${p.nombre.trim()} (${p.telefono.trim() || "S/F"})`)
        .join(" | ");
      return [
        m.numero_matricula || "",
        m.estado,
        m.codigo_seguimiento,
        m.estudiante_rut || "",
        qEsc(m.estudiante_nombres),
        qEsc(m.estudiante_apellidos),
        m.estudiante_fecha_nacimiento || "",
        qEsc(ficha.estudiante_edad),
        m.estudiante_genero || "",
        qEsc(m.estudiante_nacionalidad || "Chilena"),
        qEsc(ficha.estudiante_telefono),
        qEsc(m.estudiante_direccion),
        qEsc(m.estudiante_comuna),
        qEsc(
          m.cursos_asignado?.nombre ||
            m.cursos_postula?.nombre ||
            ficha.curso_postula_nombre ||
            ""
        ),
        qEsc(m.colegio_procedencia),
        qEsc(ficha.anio_ingreso),
        ficha.es_estudiante_nuevo ? "SI" : "NO",
        m.repite_grado ? "SI" : "NO",
        qEsc(ficha.curso_repetido),
        m.es_pie ? "SI" : "NO",
        qEsc(m.diagnostico_pie),
        ficha.entrega_carpeta_pie ? "SI" : "NO",
        qEsc(etiquetaEstadoTramite(ficha.credencial_discapacidad)),
        qEsc(m.prevision_salud),
        qEsc(ficha.tiene_alergias ? ficha.detalle_alergias || "SI" : "NO"),
        qEsc(ficha.toma_medicamento ? ficha.detalle_medicamento || "SI" : m.medicamentos || "NO"),
        qEsc(
          ficha.tiene_enfermedad_cronica ? ficha.detalle_enfermedad_cronica || "SI" : "NO"
        ),
        qEsc(
          ficha.tiene_diagnostico_medico ? ficha.detalle_diagnostico_medico || "SI" : "NO"
        ),
        qEsc(
          ficha.impedimento_ed_fisica ? ficha.motivo_impedimento_ed_fisica || "SI" : "NO"
        ),
        ficha.requiere_movilizacion_rural ? "SI" : "NO",
        qEsc(ficha.sector_movilizacion_rural),
        ficha.ascendencia_indigena ? "SI" : "NO",
        qEsc(ficha.pueblo_indigena),
        qEsc(etiquetaEstadoTramite(ficha.certificado_calidad_indigena)),
        ficha.proceso_judicial_vigente ? "SI" : "NO",
        qEsc(ficha.modalidad_retiro_jornada),
        qEsc(
          ficha.vive_con_opciones.length > 0
            ? resumirViveCon(ficha.vive_con_opciones, ficha.vive_con_otro)
            : m.estudiante_vive_con
        ),
        qEsc(ficha.modalidad_almuerzo),
        qEsc(autorizadasTxt),
        qEsc(ficha.madre.nombre_completo),
        qEsc(ficha.madre.rut),
        qEsc(ficha.madre.telefono),
        qEsc(ficha.madre.correo),
        qEsc(ficha.padre.nombre_completo),
        qEsc(ficha.padre.rut),
        qEsc(ficha.padre.telefono),
        qEsc(ficha.padre.correo),
        qEsc(`${m.apoderado_titular_nombres} ${m.apoderado_titular_apellidos}`),
        m.apoderado_titular_rut,
        m.apoderado_titular_telefono,
        m.apoderado_titular_email || "",
        ficha.autoriza_fotos_videos ? "SI" : "NO",
        ficha.autoriza_salidas_pedagogicas ? "SI" : "NO",
        ficha.autoriza_vacunacion_cesfam ? "SI" : "NO",
        ficha.autoriza_evaluacion_especialista ? "SI" : "NO",
        ficha.declara_adhesion_pei_rice_sae ? "SI" : "NO",
        ficha.opta_religion === "si" ? "SI" : ficha.opta_religion === "no" ? "NO" : "",
        m.fecha_aprobacion ? m.fecha_aprobacion.split("T")[0] : "",
      ];
    });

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

  // Exportar la ficha actual del formulario presencial a PDF
  const exportarFormularioPDF = () => {
    const { label: cursoLabel } = resolverCursoSeleccionado(
      nuevaForm.curso_id,
      opcionesCursoMatricula
    );
    const ok = exportarFichaMatriculaPDF({
      colegioNombre: colegioActual?.nombre,
      anio: periodoActivo?.anio || 2026,
      cursoNombre: cursoLabel || undefined,
      estudiante: {
        nombres: nuevaForm.estudiante_nombres,
        apellidos: nuevaForm.estudiante_apellidos,
        rut: nuevaForm.estudiante_rut,
        fecha_nacimiento: nuevaForm.estudiante_fecha_nacimiento,
        genero: nuevaForm.estudiante_genero,
        nacionalidad: nuevaForm.estudiante_nacionalidad,
        direccion: nuevaForm.estudiante_direccion,
        comuna: nuevaForm.estudiante_comuna,
      },
      academico: {
        colegio_procedencia: nuevaForm.colegio_procedencia,
        repite_grado: nuevaForm.repite_grado,
        es_pie: nuevaForm.es_pie,
        diagnostico_pie: nuevaForm.diagnostico_pie,
        prioritario_preferente: nuevaForm.prioritario_preferente,
      },
      salud: {
        prevision_salud: nuevaForm.prevision_salud,
      },
      apoderadoTitular: {
        nombres: nuevaForm.apoderado_titular_nombres,
        apellidos: nuevaForm.apoderado_titular_apellidos,
        rut: nuevaForm.apoderado_titular_rut,
        parentesco: nuevaForm.apoderado_titular_parentesco,
        telefono: nuevaForm.apoderado_titular_telefono,
        email: nuevaForm.apoderado_titular_email,
        direccion: nuevaForm.apoderado_titular_direccion,
        nivel_estudios: nuevaForm.apoderado_titular_nivel_estudios,
        ocupacion: nuevaForm.apoderado_titular_ocupacion,
      },
      apoderadoSuplente: {
        nombres: nuevaForm.apoderado_suplente_nombres,
        rut: nuevaForm.apoderado_suplente_rut,
        telefono: nuevaForm.apoderado_suplente_telefono,
      },
      observaciones: nuevaForm.observaciones_apoderado,
      ficha: nuevaFicha,
    });
    if (!ok) {
      toast.error("Habilita las ventanas emergentes en tu navegador para exportar a PDF");
    } else {
      toast.success("Ficha de matrícula generada en PDF");
    }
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
                  curso_id: prev.curso_id || "",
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
                celda: (m) =>
                  m.cursos_asignado?.nombre ||
                  m.cursos_postula?.nombre ||
                  extraerFichaExtendida(m).ficha.curso_postula_nombre ||
                  "Sin asignar",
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
        <DialogContent ocultarCerrar aria-describedby={undefined} className="bg-surface border border-border rounded-2xl max-w-4xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <DialogTitle asChild><h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-primary" />
                  Ficha de Matrícula Presencial — Admisión {periodoActivo?.anio || 2026}
                </h3></DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Planilla completa de inscripción (antecedentes del estudiante, salud, académicos, socioeconómicos, retiro, padres y autorizaciones).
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

            {/* Accesos rápidos a las 7 secciones exactas de la planilla Excel */}
            <div className="sticky top-0 z-10 flex flex-wrap gap-1.5 bg-surface/95 backdrop-blur-sm py-2 border-b border-border">
              {[
                { id: "sec-estudiante", label: "1. Estudiante" },
                { id: "sec-salud", label: "2. Salud" },
                { id: "sec-academico", label: "3. Académicos" },
                { id: "sec-socioeconomico", label: "4. Socioeconómicos" },
                { id: "sec-retiro", label: "5. Personas Autorizadas" },
                { id: "sec-padres", label: "6. Padres y Apoderados" },
                { id: "sec-autorizaciones", label: "7. Autorizaciones" },
              ].map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() =>
                    document
                      .getElementById(sec.id)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  className="px-2.5 py-1 rounded-lg bg-surface-2 hover:bg-primary/10 hover:text-primary border border-border text-[11px] font-semibold text-foreground transition-colors"
                >
                  {sec.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                nuevaMatriculaMutation.mutate();
              }}
              className="space-y-6"
            >
              {/* 1. ANTECEDENTES DEL ESTUDIANTE */}
              <div id="sec-estudiante" className="space-y-3 scroll-mt-14">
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
                          onChange={(e) => {
                            const val = e.target.value;
                            setNuevaForm({
                              ...nuevaForm,
                              estudiante_fecha_nacimiento: val,
                            });
                            const edad = calcularEdadDesdeFecha(val);
                            if (edad) {
                              setNuevaFicha((prev) => ({ ...prev, estudiante_edad: edad }));
                            }
                          }}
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
                          Nacionalidad
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Chilena"
                          value={nuevaForm.estudiante_nacionalidad}
                          onChange={(e) =>
                            setNuevaForm({ ...nuevaForm, estudiante_nacionalidad: e.target.value })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-foreground mb-1">
                          Domicilio
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Ruta Interlagos S/N"
                          value={nuevaForm.estudiante_direccion}
                          onChange={(e) =>
                            setNuevaForm({ ...nuevaForm, estudiante_direccion: e.target.value })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-foreground mb-1">
                          Comuna
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Puyehue / Osorno"
                          value={nuevaForm.estudiante_comuna}
                          onChange={(e) =>
                            setNuevaForm({ ...nuevaForm, estudiante_comuna: e.target.value })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-foreground mb-1">
                          Fono de Contacto
                        </label>
                        <input
                          type="tel"
                          placeholder="Ej. +56 9 8765 4321"
                          value={nuevaFicha.estudiante_telefono}
                          onChange={(e) =>
                            setNuevaFicha({ ...nuevaFicha, estudiante_telefono: e.target.value })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
              </div>

              {/* 2. ANTECEDENTES DE SALUD DEL ESTUDIANTE */}
              <div id="sec-salud" className="space-y-3 pt-4 border-t border-border scroll-mt-14">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-primary">
                    2. Antecedentes de Salud del Estudiante
                  </span>
                  <select
                    aria-label="Previsión de Salud"
                    value={nuevaForm.prevision_salud}
                    onChange={(e) =>
                      setNuevaForm({ ...nuevaForm, prevision_salud: e.target.value })
                    }
                    className="bg-surface-2 border border-border rounded-xl px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="FONASA">Previsión: FONASA</option>
                    <option value="ISAPRE">Previsión: ISAPRE</option>
                    <option value="DIPRECA / CAPREDENA">Previsión: DIPRECA / CAPREDENA</option>
                    <option value="Particular / Ninguna">Previsión: Particular / Ninguna</option>
                  </select>
                </div>
                <SeccionSaludDetallada ficha={nuevaFicha} onChange={setNuevaFicha} />
              </div>

              {/* 3. ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE */}
              <div id="sec-academico" className="space-y-3 pt-4 border-t border-border scroll-mt-14">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  3. Antecedentes Académicos del Estudiante
                </span>
                <div className="text-xs">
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
                    {opcionesCursoMatricula.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <SeccionAcademica
                  colegioProcedencia={nuevaForm.colegio_procedencia}
                  onChangeColegioProcedencia={(v) =>
                    setNuevaForm((prev) => ({ ...prev, colegio_procedencia: v }))
                  }
                  repiteGrado={nuevaForm.repite_grado}
                  onChangeRepiteGrado={(v) =>
                    setNuevaForm((prev) => ({ ...prev, repite_grado: v }))
                  }
                  esPie={nuevaForm.es_pie}
                  onChangeEsPie={(v) =>
                    setNuevaForm((prev) => ({
                      ...prev,
                      es_pie: v,
                      diagnostico_pie: v ? prev.diagnostico_pie : "",
                    }))
                  }
                  diagnosticoPie={nuevaForm.diagnostico_pie}
                  onChangeDiagnosticoPie={(v) =>
                    setNuevaForm((prev) => ({ ...prev, diagnostico_pie: v }))
                  }
                  ficha={nuevaFicha}
                  onChangeFicha={setNuevaFicha}
                />
              </div>

              {/* 4. ANTECEDENTES SOCIOECONÓMICOS DEL ESTUDIANTE */}
              <div
                id="sec-socioeconomico"
                className="space-y-3 pt-4 border-t border-border scroll-mt-14"
              >
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  4. Antecedentes Socioeconómicos del Estudiante
                </span>
                <SeccionSocioeconomica
                  ficha={nuevaFicha}
                  onChange={setNuevaFicha}
                  prioritario={nuevaForm.prioritario_preferente}
                  onChangePrioritario={(v) =>
                    setNuevaForm((prev) => ({ ...prev, prioritario_preferente: v }))
                  }
                />
              </div>

              {/* 5. PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE */}
              <div id="sec-retiro" className="pt-4 border-t border-border scroll-mt-14">
                <SeccionPersonasAutorizadas ficha={nuevaFicha} onChange={setNuevaFicha} />
              </div>

              {/* 6. ANTECEDENTES PADRES / APODERADOS / TUTOR LEGAL */}
              <div id="sec-padres" className="space-y-4 pt-4 border-t border-border scroll-mt-14">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  6. Antecedentes Padres / Apoderados / Tutor Legal
                </span>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <BloqueProgenitor
                    titulo="Datos de la Madre"
                    datos={nuevaFicha.madre}
                      onChange={(madre) => setNuevaFicha({ ...nuevaFicha, madre })}
                      onCopiarATitular={() => copiarProgenitorPresencial("Madre")}
                    />
                    <BloqueProgenitor
                      titulo="Datos del Padre"
                      datos={nuevaFicha.padre}
                      onChange={(padre) => setNuevaFicha({ ...nuevaFicha, padre })}
                      onCopiarATitular={() => copiarProgenitorPresencial("Padre")}
                    />
                  </div>

                  {/* Apoderado Titular */}
                  <div className="space-y-3 pt-3 border-t border-border">
                    <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                      Apoderado Titular / Tutor Legal (Obligatorio)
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
                      <div>
                        <label className="block font-semibold text-foreground mb-1">
                          Profesión u Oficio
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Técnico, Comerciante…"
                          value={nuevaForm.apoderado_titular_ocupacion}
                          onChange={(e) =>
                            setNuevaForm({
                              ...nuevaForm,
                              apoderado_titular_ocupacion: e.target.value,
                            })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-foreground mb-1">
                          Dirección
                        </label>
                        <input
                          type="text"
                          placeholder="Dirección del apoderado"
                          value={nuevaForm.apoderado_titular_direccion}
                          onChange={(e) =>
                            setNuevaForm({
                              ...nuevaForm,
                              apoderado_titular_direccion: e.target.value,
                            })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Apoderado Suplente */}
                  <div className="space-y-3 pt-3 border-t border-border">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      Apoderado Suplente (Opcional)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <input
                        type="text"
                        placeholder="Nombre completo"
                        value={nuevaForm.apoderado_suplente_nombres}
                        onChange={(e) =>
                          setNuevaForm({
                            ...nuevaForm,
                            apoderado_suplente_nombres: e.target.value,
                          })
                        }
                        className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <input
                        type="text"
                        placeholder="RUT suplente"
                        value={nuevaForm.apoderado_suplente_rut}
                        onChange={(e) =>
                          setNuevaForm({
                            ...nuevaForm,
                            apoderado_suplente_rut: e.target.value,
                          })
                        }
                        className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <input
                        type="tel"
                        placeholder="Teléfono suplente"
                        value={nuevaForm.apoderado_suplente_telefono}
                        onChange={(e) =>
                          setNuevaForm({
                            ...nuevaForm,
                            apoderado_suplente_telefono: e.target.value,
                          })
                        }
                        className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                </div>
              </div>

              {/* 7. AUTORIZACIONES Y CIERRE */}
              <div
                id="sec-autorizaciones"
                className="space-y-4 pt-4 border-t border-border scroll-mt-14"
              >
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  7. Autorizaciones y Declaración Institucional
                </span>
                <SeccionAutorizaciones
                  ficha={nuevaFicha}
                  onChange={setNuevaFicha}
                  nombreColegio={colegioActual?.nombre}
                  contextoDeclaracion={{
                    anio: periodoActivo?.anio || 2026,
                    comuna: nuevaForm.estudiante_comuna,
                    cursoNombre: resolverCursoSeleccionado(
                      nuevaForm.curso_id,
                      opcionesCursoMatricula
                    ).label,
                    estudianteNombre: `${nuevaForm.estudiante_nombres} ${nuevaForm.estudiante_apellidos}`.trim(),
                    estudianteRut: nuevaForm.estudiante_rut,
                    apoderadoNombre: `${nuevaForm.apoderado_titular_nombres} ${nuevaForm.apoderado_titular_apellidos}`.trim(),
                    apoderadoRut: nuevaForm.apoderado_titular_rut,
                  }}
                />

                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1">
                    Observaciones adicionales del apoderado (Opcional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Notas o indicaciones relevantes…"
                    value={nuevaForm.observaciones_apoderado}
                    onChange={(e) =>
                      setNuevaForm({ ...nuevaForm, observaciones_apoderado: e.target.value })
                    }
                    className="w-full bg-surface-2 border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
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

                {/* Opción de Aprobación Inmediata (solo quien puede oficializar; la base de datos lo vuelve a validar) */}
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
                          Asigna automáticamente el siguiente N° correlativo de matrícula y
                          sincroniza al estudiante en la nómina de alumnos del curso. Antes se
                          verifica la ficha: si tiene errores, o si el curso elegido aún no existe
                          en el establecimiento, queda guardada para revisión.
                        </span>
                      </div>
                    </label>
                  </div>
                )}
              </div>

              {/* Botones de Acción */}
              <div className="sticky bottom-0 z-10 bg-surface/95 backdrop-blur-sm pt-3 pb-1 border-t border-border flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={exportarFormularioPDF}
                  className="px-4 py-2 bg-surface border border-border hover:bg-surface-2 text-foreground rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-destructive" />
                  Exportar PDF
                </button>
                <div className="flex items-center gap-2.5">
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
                          ? "Matricular y Oficializar"
                          : "Guardar Solicitud"}
                      </>
                    )}
                  </button>
                </div>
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
