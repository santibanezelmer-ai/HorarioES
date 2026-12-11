import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Printer,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Download,
  Clock,
  X,
  Check,
  Building2,
  Phone,
  Mail,
  MapPin,
  Calendar,
  HeartPulse,
  BookOpen,
  User,
  ShieldCheck,
  FileCheck2,
  Upload,
  AlertCircle,
  Sparkles,
  PencilLine,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import { obtenerUrlDocumentoMatricula } from "@/lib/documentos-matricula.functions";
import {
  confirmarDocumentoSecretaria,
  incorporarDocumentoSecretaria,
} from "@/lib/secretaria-documentos.functions";
import { MIMES_PERMITIDOS, TAMANO_MAXIMO_DOCUMENTO } from "@/lib/matricula-documentos.shared";
import { PageHeader } from "@/components/PageHeader";
import { FichaMatriculaVista } from "@/components/matricula/FichaMatriculaVista";
import { MAX_AUTORIZADOS } from "@/lib/matricula-ficha";
import { VerificacionPanel } from "@/components/matricula/VerificacionPanel";
import { CorregirMatriculaDialog } from "@/components/matricula/CorregirMatriculaDialog";
import { usePermisosMatricula } from "@/lib/use-permisos-matricula";
import { useUserRoles } from "@/lib/use-role";
import {
  leerVerificacion,
  mensajeErrorMatricula,
  sePuedeOficializar,
} from "@/lib/matricula-revision";
import { printFit } from "@/lib/print";
import { exportarFichaMatriculaPDF } from "@/lib/ficha-matricula-pdf";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type {
  Matricula,
  MatriculaEstado,
  MatriculaDocumento,
} from "@/lib/matricula.types";
import {
  OPCIONES_VIVE_CON,
  calcularEdadDesdeFecha,
  empaquetarObservacionesConFicha,
  etiquetaEstadoTramite,
  extraerFichaExtendida,
  limpiarFichaParaGuardar,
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

export const Route = createFileRoute("/matricula/$id")({
  head: () => ({ meta: [{ title: "Ficha de Matrícula — HorarioES" }] }),
  component: FichaMatriculaAdminPage,
});

const ESTADO_BADGE: Record<
  MatriculaEstado,
  { label: string; bg: string; text: string; border: string; icon: any }
> = {
  borrador: {
    label: "Borrador",
    bg: "bg-muted",
    text: "text-muted-foreground",
    border: "border-border",
    icon: Clock,
  },
  solicitada: {
    label: "Nueva Solicitud",
    bg: "bg-info/10",
    text: "text-info",
    border: "border-info/30",
    icon: Sparkles,
  },
  en_revision: {
    label: "En Revisión",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
    icon: Clock,
  },
  observada: {
    label: "Observada",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
    icon: AlertTriangle,
  },
  verificada: {
    label: "Verificada",
    bg: "bg-primary/10",
    text: "text-primary",
    border: "border-primary/30",
    icon: ShieldCheck,
  },
  aprobada: {
    label: "Matriculado / Aprobado",
    bg: "bg-success/10",
    text: "text-success",
    border: "border-success/30",
    icon: CheckCircle2,
  },
  rechazada: {
    label: "Rechazada",
    bg: "bg-destructive/10",
    text: "text-destructive",
    border: "border-destructive/30",
    icon: X,
  },
  retirada: {
    label: "Retirado",
    bg: "bg-slate-500/10",
    text: "text-slate-400",
    border: "border-slate-500/30",
    icon: AlertCircle,
  },
};

function FichaMatriculaAdminPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { profile, session } = useAuth();
  const { permisos } = usePermisosMatricula();
  // Quien solo tiene el rol «viewer» no puede modificar (política RLS c1_viewer_sin_modificacion):
  // no se le muestran acciones que la base de datos rechazaría.
  const { data: rolesUsuario = [] } = useUserRoles();
  const soloLectura = rolesUsuario.length > 0 && rolesUsuario.every((r) => r === "viewer");
  const [verFicha, setVerFicha] = useState(false);
  const [corregir, setCorregir] = useState(false);
  const colegioId = profile?.colegio_id;
  const queryClient = useQueryClient();
  // Cargar colegio info para la impresión
  const { data: colegioData } = useQuery({
    queryKey: ["colegio-info", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data } = await supabase
        .from("colegios")
        .select("id, nombre, slug, logo_url")
        .eq("id", colegioId!)
        .maybeSingle();
      return data;
    },
  });

  const [obsInterna, setObsInterna] = useState("");
  const [obsModificada, setObsModificada] = useState(false);
  const [isApprovingModalOpen, setIsApprovingModalOpen] = useState(false);
  const [selectedCursoId, setSelectedCursoId] = useState("");
  const [isObservarModalOpen, setIsObservarModalOpen] = useState(false);
  const [motivoObservacion, setMotivoObservacion] = useState("");
  const [isEditFichaOpen, setIsEditFichaOpen] = useState(false);
  const [editFicha, setEditFicha] = useState<FichaMatriculaExtendida | null>(null);
  const [editInicial, setEditInicial] = useState<{
    ficha: FichaMatriculaExtendida;
    comentario: string;
    teniaRespaldo: boolean;
    base: {
      colegio_procedencia: string;
      repite_grado: boolean;
      es_pie: boolean;
      diagnostico_pie: string;
      prevision_salud: string;
      prioritario_preferente: boolean;
      comentario_apoderado: string;
    };
  } | null>(null);
  const [editBase, setEditBase] = useState({
    colegio_procedencia: "",
    repite_grado: false,
    es_pie: false,
    diagnostico_pie: "",
    prevision_salud: "FONASA",
    prioritario_preferente: false,
    comentario_apoderado: "",
  });

  // v7 (D16): secretaría adjunta documentos con autorización emitida por el servidor,
  // token firmado de subida sin upsert y confirmación con ticket.
  const [adjTipo, setAdjTipo] = useState<"nacimiento" | "notas" | "salud" | "otro">("otro");
  const [adjSensible, setAdjSensible] = useState(false);
  const [adjArchivo, setAdjArchivo] = useState<File | null>(null);
  const [adjEnCurso, setAdjEnCurso] = useState(false);

  const adjuntarDocumento = async () => {
    const token = session?.access_token;
    if (!token) {
      toast.error("Tu sesión expiró. Vuelve a iniciar sesión.");
      return;
    }
    if (!adjArchivo) return;
    const mime = adjArchivo.type as (typeof MIMES_PERMITIDOS)[number];
    if (!MIMES_PERMITIDOS.includes(mime)) {
      toast.error("Formato no permitido. Usa PDF, JPEG, PNG, WebP o HEIC.");
      return;
    }
    if (adjArchivo.size < 1 || adjArchivo.size > TAMANO_MAXIMO_DOCUMENTO) {
      toast.error("El archivo debe pesar entre 1 byte y 10 MB.");
      return;
    }
    setAdjEnCurso(true);
    try {
      const emitida = await incorporarDocumentoSecretaria({
        data: {
          accessToken: token,
          matriculaId: id,
          tipo: adjTipo,
          mime,
          tamano: adjArchivo.size,
          nombre: adjArchivo.name.slice(0, 150),
          sensible: adjSensible || adjTipo === "salud",
        },
      });
      const subida = await supabase.storage
        .from("matriculas")
        .uploadToSignedUrl(emitida.ruta, emitida.token, adjArchivo, { contentType: mime });
      if (subida.error) throw new Error("No fue posible subir el archivo");
      const resultado = await confirmarDocumentoSecretaria({
        data: { accessToken: token, ticket: emitida.ticket },
      });
      const estado = Object.values(resultado)[0];
      if (!estado) {
        toast.error("No fue posible confirmar el documento. Revisa tus permisos.");
      } else if (estado === "registrado") {
        toast.success("Documento incorporado");
      } else if (estado === "rechazado") {
        toast.error("El archivo no corresponde al formato o tamaño declarado");
      } else {
        toast.message("Documento recibido; se está verificando");
      }
      setAdjArchivo(null);
      refetchDocs();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No fue posible adjuntar el documento");
    } finally {
      setAdjEnCurso(false);
    }
  };

  // v7: los documentos se abren con una URL firmada de corta duración emitida por el servidor.
  const abrirDocumento = async (documentoId: string) => {
    const token = session?.access_token;
    if (!token) {
      toast.error("Tu sesión expiró. Vuelve a iniciar sesión.");
      return;
    }
    // Se abre la pestaña antes del await para que el navegador no la bloquee.
    const ventana = window.open("", "_blank");
    if (ventana) ventana.opener = null;
    try {
      const r = await obtenerUrlDocumentoMatricula({ data: { accessToken: token, documentoId } });
      if (r.sinVerificacion) {
        toast.message("Documento sin verificación de integridad (registro antiguo).");
      }
      if (ventana) ventana.location.href = r.url;
      else window.location.href = r.url;
    } catch (e) {
      ventana?.close();
      toast.error(e instanceof Error ? e.message : "No fue posible abrir el documento");
    }
  };

  // Cargar registro de matrícula completo
  const {
    data: matricula,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["matricula-detail", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("matriculas")
        .select(
          `
          *,
          cursos_postula:cursos!matriculas_curso_postula_id_fkey(id, nombre, nivel),
          cursos_asignado:cursos!matriculas_curso_asignado_id_fkey(id, nombre, nivel),
          periodos_matricula:periodos_matricula(id, anio, nombre)
        `
        )
        .eq("id", id)
        .single();

      if (error) throw error;
      const mat = data as unknown as Matricula;
      setObsInterna(mat.observaciones_internas || "");
      setSelectedCursoId(
        mat.curso_asignado_id || mat.curso_postula_id || ""
      );
      return mat;
    },
  });

  // Cargar documentos asociados a esta matrícula
  const { data: documentos = [], refetch: refetchDocs } = useQuery({
    queryKey: ["matricula-docs", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("matricula_documentos")
        .select("*")
        .eq("matricula_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data || []) as MatriculaDocumento[];
    },
  });

  // Cursos disponibles para asignar
  const { data: cursos = [] } = useQuery({
    queryKey: ["cursos-select", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cursos")
        .select("id, nombre, nivel")
        .eq("colegio_id", colegioId!)
        .order("nombre", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  // Mutación: Guardar la Ficha Admisión 2026 (antecedentes en `datos_ficha`).
  // Solo se envían las columnas que realmente cambiaron, para no reescribir lo que declaró el
  // apoderado ni invalidar una verificación sin motivo. En una matrícula oficializada solo se
  // guardan los antecedentes: los datos de la ficha se corrigen con la corrección auditada.
  const mutationGuardarFicha = useMutation({
    mutationFn: async () => {
      if (!matricula || !editFicha || !editInicial) return;
      const fichaFinal = limpiarFichaParaGuardar({
        ...editFicha,
        estudiante_edad:
          editFicha.estudiante_edad.trim() ||
          calcularEdadDesdeFecha(matricula.estudiante_fecha_nacimiento),
      });
      const actual = matricula as unknown as Record<string, unknown>;
      const cambios: Record<string, unknown> = {};
      const fijar = (campo: string, valor: unknown) => {
        if ((actual[campo] ?? null) !== (valor ?? null)) cambios[campo] = valor;
      };
      // Solo lo que la persona cambió en el editor (los valores por defecto del formulario, como
      // «FONASA» para una previsión vacía, no se escriben si no se tocaron).
      const ib = editInicial.base;
      const tocado = (k: keyof typeof editBase) => editBase[k] !== ib[k];
      if (tocado("colegio_procedencia"))
        fijar("colegio_procedencia", editBase.colegio_procedencia.trim() || null);
      if (tocado("repite_grado")) fijar("repite_grado", editBase.repite_grado);
      if (tocado("es_pie")) fijar("es_pie", editBase.es_pie);
      if (tocado("es_pie") || tocado("diagnostico_pie"))
        fijar("diagnostico_pie", editBase.es_pie ? editBase.diagnostico_pie.trim() || null : null);
      if (tocado("prevision_salud")) fijar("prevision_salud", editBase.prevision_salud || null);
      if (tocado("prioritario_preferente"))
        fijar("prioritario_preferente", editBase.prioritario_preferente);
      const ini = editInicial.ficha;
      const saludCambio =
        JSON.stringify([
          fichaFinal.tiene_alergias, fichaFinal.detalle_alergias, fichaFinal.toma_medicamento,
          fichaFinal.detalle_medicamento, fichaFinal.tiene_enfermedad_cronica,
          fichaFinal.detalle_enfermedad_cronica, fichaFinal.tiene_diagnostico_medico,
          fichaFinal.detalle_diagnostico_medico, fichaFinal.impedimento_ed_fisica,
          fichaFinal.motivo_impedimento_ed_fisica,
        ]) !==
        JSON.stringify([
          ini.tiene_alergias, ini.detalle_alergias.trim(), ini.toma_medicamento,
          ini.detalle_medicamento.trim(), ini.tiene_enfermedad_cronica,
          ini.detalle_enfermedad_cronica.trim(), ini.tiene_diagnostico_medico,
          ini.detalle_diagnostico_medico.trim(), ini.impedimento_ed_fisica,
          ini.motivo_impedimento_ed_fisica.trim(),
        ]);
      if (saludCambio) {
        fijar("alergias_enfermedades", resumirSaludLegado(fichaFinal) || null);
        fijar(
          "medicamentos",
          fichaFinal.toma_medicamento ? fichaFinal.detalle_medicamento.trim() || "Sí" : null,
        );
      }
      if (
        fichaFinal.vive_con_opciones.length > 0 &&
        JSON.stringify([fichaFinal.vive_con_opciones, fichaFinal.vive_con_otro]) !==
          JSON.stringify([ini.vive_con_opciones, ini.vive_con_otro.trim()])
      ) {
        fijar("estudiante_vive_con", resumirViveCon(fichaFinal.vive_con_opciones, fichaFinal.vive_con_otro));
      }
      // Comentario libre del apoderado: si venía con el bloque de respaldo de versiones
      // anteriores, se deja solo el comentario (los antecedentes pasan a `datos_ficha`).
      if (
        editBase.comentario_apoderado.trim() !== editInicial.comentario.trim() ||
        editInicial.teniaRespaldo
      ) {
        fijar("observaciones_apoderado", editBase.comentario_apoderado.trim() || null);
      }

      const esOficial = matricula.estado === "aprobada" || matricula.estado === "retirada";
      if (esOficial && Object.keys(cambios).length > 0) {
        throw new Error(
          "La matrícula está oficializada: aquí solo se guardan los antecedentes de la ficha. " +
            "Previsión, PIE, procedencia, repitencia, salud declarada y comentario se corrigen con «Corregir datos», que deja registro.",
        );
      }

      const updatedAt = new Date().toISOString();
      const intento = await supabase
        .from("matriculas")
        .update({ ...cambios, datos_ficha: fichaFinal, updated_at: updatedAt })
        .eq("id", id);

      if (intento.error) {
        // Compatibilidad (LeonYaM): si la base aún no tiene `datos_ficha`, la ficha se guarda en el
        // respaldo estructurado de `observaciones_apoderado`. Con la columna presente no se usa,
        // para que haya una sola fuente de datos.
        const msg = intento.error.message || "";
        if (msg.includes("datos_ficha") || intento.error.code === "PGRST204") {
          const fallback = await supabase
            .from("matriculas")
            .update({
              ...cambios,
              observaciones_apoderado: empaquetarObservacionesConFicha(
                editBase.comentario_apoderado,
                fichaFinal,
              ),
              updated_at: updatedAt,
            })
            .eq("id", id);
          if (fallback.error) throw fallback.error;
        } else {
          throw intento.error;
        }
      }
    },
    onSuccess: () => {
      toast.success("Ficha de matrícula actualizada correctamente");
      setIsEditFichaOpen(false);
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      refetch();
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "Error al actualizar la ficha"));
    },
  });

  const handlePrint = () => {
    printFit("ficha-matricula-print", "portrait");
  };

  const abrirEditorFicha = () => {
    if (!matricula) return;
    const { ficha: fActual, comentarioApoderado: cActual } = extraerFichaExtendida(matricula);
    setEditFicha({
      ...fActual,
      personas_autorizadas_retiro:
        fActual.personas_autorizadas_retiro.length >= 3
          ? fActual.personas_autorizadas_retiro
          : [
              ...fActual.personas_autorizadas_retiro,
              { nombre: "", telefono: "" },
              { nombre: "", telefono: "" },
              { nombre: "", telefono: "" },
            ].slice(0, 3),
    });
    const baseInicial = {
      colegio_procedencia: matricula.colegio_procedencia || "",
      repite_grado: Boolean(matricula.repite_grado),
      es_pie: Boolean(matricula.es_pie),
      diagnostico_pie: matricula.diagnostico_pie || "",
      prevision_salud: matricula.prevision_salud || "FONASA",
      prioritario_preferente: Boolean(matricula.prioritario_preferente),
      comentario_apoderado: cActual,
    };
    setEditBase(baseInicial);
    setEditInicial({
      ficha: fActual,
      comentario: cActual,
      teniaRespaldo: (matricula.observaciones_apoderado ?? "").includes("---FICHA_MATRICULA_V2---"),
      base: baseInicial,
    });
    setIsEditFichaOpen(true);
  };

  // Mutación: Guardar observaciones internas
  const mutationObs = useMutation({
    mutationFn: async (text: string) => {
      const { error } = await supabase
        .from("matriculas")
        .update({
          observaciones_internas: text,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Observaciones internas actualizadas");
      setObsModificada(false);
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
    },
    onError: (err: any) => {
      toast.error(`Error al guardar: ${err.message}`);
    },
  });

  // Mutación: Aprobar Matrícula (RPC atómica)
  const mutationAprobar = useMutation({
    mutationFn: async ({ cursoId }: { cursoId: string }) => {
      // El revisor es siempre el usuario de la sesión: lo determina la base de datos.
      const { data, error } = await supabase.rpc("aprobar_matricula", {
        p_matricula_id: id,
        p_curso_id: cursoId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (data: any) => {
      toast.success(
        `¡Matrícula aprobada exitosamente! Asignado N° ${data?.numero_matricula || ""}`
      );
      setIsApprovingModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      queryClient.invalidateQueries({ queryKey: ["matriculas-stats"] });
      refetch();
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "No se pudo oficializar la matrícula"));
      // La verificación que hizo la base de datos puede haber cambiado
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
    },
  });

  // Mutación: Verificar ficha (RUN, duplicados, año, curso, cupo, obligatorios, apoderado)
  const mutationVerificar = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("verificar_matricula", {
        p_matricula_id: id,
        p_curso_id: selectedCursoId || undefined,
      });
      if (error) throw error;
      return leerVerificacion(data);
    },
    onSuccess: (r) => {
      if (r?.ok) toast.success("Ficha verificada: lista para oficializar");
      else toast.warning("La ficha tiene observaciones que impiden oficializar");
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "No se pudo verificar la ficha"));
    },
  });

  // Mutación: Cambiar Estado
  const mutationCambiarEstado = useMutation({
    mutationFn: async ({
      nuevoEstado,
      observacion,
    }: {
      nuevoEstado: MatriculaEstado;
      observacion?: string;
    }) => {
      const updates: any = {
        estado: nuevoEstado,
        updated_at: new Date().toISOString(),
      };
      if (observacion !== undefined) {
        // v7 (D4): el motivo visible para el apoderado va en su propia columna;
        // las notas internas de secretaría no se sobrescriben.
        updates.motivo_observacion_publico = observacion;
      }
      const { error } = await supabase
        .from("matriculas")
        .update(updates)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      toast.success(`Estado cambiado a ${variables.nuevoEstado}`);
      setIsObservarModalOpen(false);
      setMotivoObservacion("");
      queryClient.invalidateQueries({ queryKey: ["matricula-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["matriculas-list"] });
      refetch();
    },
    onError: (err: unknown) => {
      toast.error(mensajeErrorMatricula(err, "No se pudo actualizar el estado"));
    },
  });

  // Mutación: Actualizar estado de documento
  const mutationDocEstado = useMutation({
    mutationFn: async ({
      docId,
      estado,
    }: {
      docId: string;
      estado: "pendiente" | "aprobado" | "rechazado";
    }) => {
      const { error } = await supabase
        .from("matricula_documentos")
        .update({ estado })
        .eq("id", docId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Estado del documento actualizado");
      refetchDocs();
    },
    onError: (err: any) => {
      toast.error(`Error en documento: ${err.message}`);
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <p className="text-sm text-muted-foreground">Cargando ficha oficial de matrícula…</p>
      </div>
    );
  }

  if (!matricula) {
    return (
      <div className="space-y-6">
        <Link
          to="/matricula"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Volver a Matrícula
        </Link>
        <div className="text-center py-16 bg-surface border border-border rounded-xl">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-3" />
          <h2 className="text-lg font-bold">Ficha no encontrada</h2>
          <p className="text-sm text-muted-foreground mt-1">
            El registro de matrícula solicitado no existe o no tienes permisos para visualizarlo.
          </p>
        </div>
      </div>
    );
  }
  const oficializada = matricula.estado === "aprobada" || matricula.estado === "retirada";


  // v7 (D4): motivo de observación visible para el apoderado (columna nueva de M1a)
  const motivoPublico = (matricula as { motivo_observacion_publico?: string | null })
    .motivo_observacion_publico;

  const verificacion = leerVerificacion(matricula.verificacion);
  const { ficha, comentarioApoderado } = extraerFichaExtendida(matricula);
  const viveConTexto =
    ficha.vive_con_opciones.length > 0
      ? resumirViveCon(ficha.vive_con_opciones, ficha.vive_con_otro)
      : matricula.estudiante_vive_con || "No especificado";
  // Siempre las seis filas que admite la ficha: las vacías quedan para completar a mano.
  const personasAutorizadasPrint = [
    ...ficha.personas_autorizadas_retiro,
    ...Array.from({ length: MAX_AUTORIZADOS }, () => ({ nombre: "", telefono: "" })),
  ].slice(0, MAX_AUTORIZADOS);

  const badge = ESTADO_BADGE[matricula.estado] || ESTADO_BADGE.solicitada;
  const BadgeIcon = badge.icon;
  const cursoActual =
    matricula.cursos_asignado?.nombre ||
    matricula.cursos_postula?.nombre ||
    "Sin curso asignado";

  return (
    <div className="space-y-6 pb-16">
      {/* Barra de navegación superior */}
      <div className="flex items-center justify-between">
        <Link
          to="/matricula"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors font-medium"
        >
          <ArrowLeft className="w-4 h-4" /> Volver al Libro de Matrícula
        </Link>

        {/* Acciones de Cabecera */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!soloLectura && (permisos.verificar || !oficializada) && matricula.estado !== "rechazada" && (
          <button
            type="button"
            onClick={abrirEditorFicha}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 rounded-lg text-xs font-semibold shadow-sm transition-all"
          >
            <Pencil className="w-4 h-4" /> Editar Ficha
          </button>
          )}

          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface hover:bg-surface-2 text-foreground border border-border rounded-lg text-xs font-semibold shadow-sm transition-all"
          >
            <Printer className="w-4 h-4 text-primary" /> Imprimir Ficha Oficial
          </button>

          <button
            onClick={() => setVerFicha(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface hover:bg-surface-2 text-foreground border border-border rounded-lg text-xs font-semibold shadow-sm transition-all"
          >
            <Printer className="w-4 h-4 text-primary" /> Ficha: imprimir / PDF
          </button>

          {permisos.verificar && (oficializada || sePuedeOficializar(matricula.estado)) && (
            <button
              onClick={() => setCorregir(true)}
              title="Corrección con motivo y registro del valor anterior y el nuevo"
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-surface hover:bg-surface-2 text-foreground border border-border rounded-lg text-xs font-semibold shadow-sm transition-all"
            >
              <PencilLine className="w-4 h-4 text-primary" />
              {!oficializada ? "Corrección auditada" : permisos.aprobar ? "Corregir datos" : "Correcciones"}
            </button>
          )}

          {permisos.verificar && sePuedeOficializar(matricula.estado) && (
            <button
              onClick={() => mutationVerificar.mutate()}
              disabled={mutationVerificar.isPending}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-primary/10 text-primary hover:bg-primary/20 border border-primary/30 rounded-lg text-xs font-semibold transition-all disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {mutationVerificar.isPending ? "Verificando…" : "Verificar"}
            </button>
          )}

          {permisos.aprobar && sePuedeOficializar(matricula.estado) && (
            <button
              onClick={() => setIsApprovingModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-success hover:bg-success text-success-foreground rounded-lg text-xs font-bold shadow-md shadow-success/20 transition-all"
            >
              <CheckCircle2 className="w-4 h-4" /> Aprobar y oficializar
            </button>
          )}

          {!soloLectura && sePuedeOficializar(matricula.estado) && matricula.estado !== "observada" && (
            <button
              onClick={() => setIsObservarModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-warning/10 text-warning hover:bg-warning/20 border border-warning/30 rounded-lg text-xs font-semibold transition-all"
            >
              <AlertTriangle className="w-4 h-4" /> Observar
            </button>
          )}

          {!soloLectura && matricula.estado === "solicitada" && (
            <button
              onClick={() =>
                mutationCambiarEstado.mutate({ nuevoEstado: "en_revision" })
              }
              className="inline-flex items-center gap-2 px-3 py-2 bg-surface-2 hover:bg-surface-3 text-foreground rounded-lg text-xs font-semibold transition-all"
            >
              <Clock className="w-4 h-4" /> En Revisión
            </button>
          )}
        </div>
      </div>

      {/* Tarjeta de Resumen / Status Banner */}
      <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
              <User className="w-7 h-7 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground">
                  {matricula.estudiante_apellidos}, {matricula.estudiante_nombres}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${badge.bg} ${badge.text} ${badge.border}`}
                >
                  <BadgeIcon className="w-3.5 h-3.5" />
                  {badge.label}
                </span>
                {matricula.es_pie && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/30">
                    Estudiante PIE
                  </span>
                )}
                {matricula.prioritario_preferente && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/30">
                    Alumno Prioritario SEP
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground flex-wrap">
                <span className="font-mono bg-surface-2 px-2 py-0.5 rounded text-foreground">
                  RUT: {matricula.estudiante_rut || "Sin RUT (IPE)"}
                </span>
                <span>
                  Curso: <strong className="text-foreground">{cursoActual}</strong>
                </span>
                <span>
                  Período:{" "}
                  <strong className="text-foreground">
                    {matricula.periodos_matricula?.nombre || "2026"}
                  </strong>
                </span>
                <span className="font-mono">
                  Seguimiento:{" "}
                  <strong className="text-primary">
                    {matricula.codigo_seguimiento}
                  </strong>
                </span>
                {matricula.numero_matricula && (
                  <span className="font-mono font-bold text-success">
                    N° Matrícula: #{matricula.numero_matricula}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="text-right text-xs text-muted-foreground border-t md:border-t-0 pt-3 md:pt-0">
            <div>
              Registrado el:{" "}
              <strong className="text-foreground">
                {new Date(matricula.created_at).toLocaleDateString("es-CL", {
                  day: "2-digit",
                  month: "long",
                  year: "numeric",
                })}
              </strong>
            </div>
            {matricula.fecha_aprobacion && (
              <div className="mt-1 text-success font-medium">
                Aprobado el:{" "}
                {new Date(matricula.fecha_aprobacion).toLocaleDateString("es-CL")}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Verificación antes de oficializar */}
      {matricula.estado !== "aprobada" && (
        <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" /> Verificación de la ficha
          </h2>
          <VerificacionPanel resultado={verificacion} />
          {!permisos.aprobar && sePuedeOficializar(matricula.estado) && (
            <p className="text-[11px] text-muted-foreground">
              Oficializar corresponde a Administración, Dirección o a quien ellas autoricen.
            </p>
          )}
        </div>
      )}

      {/* Grid Principal de Datos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Columna Izquierda / Central: Ficha Técnica (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Datos Personales del Estudiante */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <User className="w-4 h-4 text-primary" />
                1. Antecedentes del Estudiante
              </h3>
              <span className="text-[11px] text-muted-foreground font-mono">
                Identificación Oficial
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px]">Nombres completos</span>
                <span className="font-semibold text-foreground text-sm">
                  {matricula.estudiante_nombres}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Apellidos</span>
                <span className="font-semibold text-foreground text-sm">
                  {matricula.estudiante_apellidos}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">RUN / IPE</span>
                <span className="font-mono font-medium text-foreground">
                  {matricula.estudiante_rut || "No registra"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Fecha de Nacimiento</span>
                <span className="font-medium text-foreground">
                  {matricula.estudiante_fecha_nacimiento || "No especificada"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Edad</span>
                <span className="font-medium text-foreground">
                  {ficha.estudiante_edad || "—"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Fono de Contacto</span>
                <span className="font-mono font-medium text-foreground">
                  {ficha.estudiante_telefono || "No registrado"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Sexo / Género</span>
                <span className="font-medium text-foreground capitalize">
                  {matricula.estudiante_genero || "No especificado"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Nacionalidad</span>
                <span className="font-medium text-foreground">
                  {matricula.estudiante_nacionalidad || "Chilena"}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-muted-foreground block text-[11px]">Dirección y Residencia</span>
                <span className="font-medium text-foreground flex items-center gap-1.5 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                  {matricula.estudiante_direccion || "Sin dirección registrada"}
                  {matricula.estudiante_comuna ? `, ${matricula.estudiante_comuna}` : ""}
                  {matricula.estudiante_region ? ` (${matricula.estudiante_region})` : ""}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-muted-foreground block text-[11px]">Con quién vive en casa</span>
                <span className="font-medium text-foreground">{viveConTexto}</span>
              </div>
            </div>
          </div>

          {/* 2. Antecedentes Académicos */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <BookOpen className="w-4 h-4 text-primary" />
                2. Antecedentes Académicos y Apoyo PIE
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px]">Curso que Postula</span>
                <span className="font-semibold text-foreground text-sm">
                  {matricula.cursos_postula?.nombre || ficha.curso_postula_nombre || "No especificado"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Curso Definitivo Asignado</span>
                <span className="font-semibold text-success text-sm">
                  {matricula.cursos_asignado?.nombre || "Pendiente de aprobación"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Establecimiento de Procedencia</span>
                <span className="font-medium text-foreground">
                  {matricula.colegio_procedencia || "Estudiante de continuidad"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Año de Ingreso / Tipo</span>
                <span className="font-medium text-foreground">
                  {ficha.anio_ingreso || "—"} ·{" "}
                  {ficha.es_estudiante_nuevo ? "Estudiante nuevo/a" : "Continuidad / antiguo"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">¿Ha repetido de curso?</span>
                <span className="font-medium text-foreground">
                  {matricula.repite_grado
                    ? `Sí${ficha.curso_repetido ? ` (${ficha.curso_repetido})` : ""}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">¿Requiere apoyo PIE?</span>
                <span className={`font-bold ${matricula.es_pie ? "text-primary" : "text-muted-foreground"}`}>
                  {matricula.es_pie ? "Sí" : "No"}
                  {matricula.es_pie
                    ? ` · Entrega carpeta PIE: ${ficha.entrega_carpeta_pie ? "Sí" : "No"}`
                    : ""}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Credencial de Discapacidad</span>
                <span className="font-medium text-foreground">
                  {etiquetaEstadoTramite(ficha.credencial_discapacidad)}
                </span>
              </div>
              {matricula.es_pie && (
                <div className="sm:col-span-2 bg-primary/5 border border-primary/20 rounded-lg p-3">
                  <span className="text-primary block text-[11px] font-bold">
                    Diagnóstico / Condición PIE
                  </span>
                  <p className="text-foreground mt-0.5 text-xs font-medium">
                    {matricula.diagnostico_pie || "En evaluación psicopedagógica"}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 3. Salud del Estudiante */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <HeartPulse className="w-4 h-4 text-destructive" />
                3. Antecedentes de Salud del Estudiante
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px]">Previsión de Salud</span>
                <span className="font-medium text-foreground">
                  {matricula.prevision_salud || "FONASA / Sin registrar"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Alergias</span>
                <span className="font-medium text-foreground">
                  {ficha.tiene_alergias
                    ? `Sí — ${ficha.detalle_alergias || "Sin detalle"}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Toma algún medicamento</span>
                <span className="font-medium text-foreground">
                  {ficha.toma_medicamento
                    ? `Sí — ${ficha.detalle_medicamento || matricula.medicamentos || "Sin detalle"}`
                    : matricula.medicamentos || "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Enfermedad crónica</span>
                <span className="font-medium text-foreground">
                  {ficha.tiene_enfermedad_cronica
                    ? `Sí — ${ficha.detalle_enfermedad_cronica || "Sin detalle"}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Diagnóstico médico</span>
                <span className="font-medium text-foreground">
                  {ficha.tiene_diagnostico_medico
                    ? `Sí — ${ficha.detalle_diagnostico_medico || "Sin detalle"}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">
                  Impedimento para Educación Física
                </span>
                <span className="font-medium text-foreground">
                  {ficha.impedimento_ed_fisica
                    ? `Sí — ${ficha.motivo_impedimento_ed_fisica || "Sin motivo"}`
                    : "No"}
                </span>
              </div>
            </div>
          </div>

          {/* 4. Antecedentes Socioeconómicos y Retiro */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <Building2 className="w-4 h-4 text-primary" />
                4. Antecedentes Socioeconómicos, Jornada y Retiro
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px]">
                  Movilización rural por subvención del Estado
                </span>
                <span className="font-medium text-foreground">
                  {ficha.requiere_movilizacion_rural
                    ? `Sí — Sector: ${ficha.sector_movilizacion_rural || "Sin especificar"}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Ascendencia indígena</span>
                <span className="font-medium text-foreground">
                  {ficha.ascendencia_indigena
                    ? `Sí — ${ficha.pueblo_indigena || "Sin especificar"}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">
                  Certificado de calidad indígena
                </span>
                <span className="font-medium text-foreground">
                  {etiquetaEstadoTramite(ficha.certificado_calidad_indigena)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">
                  Proceso judicial vigente vinculado al estudiante
                </span>
                <span
                  className={`font-medium ${
                    ficha.proceso_judicial_vigente ? "text-warning font-bold" : "text-foreground"
                  }`}
                >
                  {ficha.proceso_judicial_vigente
                    ? `Sí${ficha.detalle_proceso_judicial ? ` — ${ficha.detalle_proceso_judicial}` : ""}`
                    : "No"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">
                  Retiro al término de jornada escolar
                </span>
                <span className="font-medium text-foreground">
                  {ficha.modalidad_retiro_jornada || "No especificado"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Modalidad de almuerzo</span>
                <span className="font-medium text-foreground">
                  {ficha.modalidad_almuerzo || "No especificado"}
                </span>
              </div>
            </div>

            {/* Personas Autorizadas para Retirar */}
            <div className="pt-3 border-t border-border space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
                Personas Autorizadas para Retirar al Estudiante
              </span>
              {ficha.personas_autorizadas_retiro.filter((p) => p.nombre.trim() || p.telefono.trim())
                .length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No se registraron personas adicionales autorizadas.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ficha.personas_autorizadas_retiro
                    .filter((p) => p.nombre.trim() || p.telefono.trim())
                    .map((p, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-surface-2/40 border border-border flex items-center justify-between text-xs"
                      >
                        <span className="font-semibold text-foreground">{p.nombre || "—"}</span>
                        <span className="font-mono text-muted-foreground">{p.telefono || "—"}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* 5. Padres, Apoderados y Tutor Legal */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <ShieldCheck className="w-4 h-4 text-success" />
                5. Antecedentes Padres, Apoderados y Tutor Legal
              </h3>
            </div>

            {/* Datos de la Madre y del Padre */}
            {(ficha.madre.nombre_completo ||
              ficha.madre.rut ||
              ficha.padre.nombre_completo ||
              ficha.padre.rut) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {[
                  { titulo: "Datos de la Madre", data: ficha.madre },
                  { titulo: "Datos del Padre", data: ficha.padre },
                ].map((bloque) => (
                  <div
                    key={bloque.titulo}
                    className="p-3.5 rounded-xl bg-surface-2/30 border border-border space-y-1.5"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
                      {bloque.titulo}
                    </span>
                    <div>
                      <span className="text-muted-foreground">Nombre: </span>
                      <span className="font-semibold text-foreground">
                        {bloque.data.nombre_completo || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">RUT: </span>
                      <span className="font-mono text-foreground">{bloque.data.rut || "—"}</span>
                      {" · "}
                      <span className="text-muted-foreground">F. Nac.: </span>
                      <span className="text-foreground">{bloque.data.fecha_nacimiento || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Profesión / Oficio: </span>
                      <span className="text-foreground">{bloque.data.profesion_oficio || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Nivel Educacional: </span>
                      <span className="text-foreground">{bloque.data.nivel_educacional || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Dirección: </span>
                      <span className="text-foreground">{bloque.data.direccion || "—"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Teléfono: </span>
                      <span className="font-mono text-foreground">{bloque.data.telefono || "—"}</span>
                      {" · "}
                      <span className="text-muted-foreground">Correo: </span>
                      <span className="text-foreground">{bloque.data.correo || "—"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Apoderado Titular */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                Apoderado Titular
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-surface-2/40 p-3.5 rounded-lg border border-border">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Nombre Completo</span>
                  <span className="font-semibold text-foreground">
                    {matricula.apoderado_titular_nombres}{" "}
                    {matricula.apoderado_titular_apellidos}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">RUT</span>
                  <span className="font-mono font-medium text-foreground">
                    {matricula.apoderado_titular_rut}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Parentesco</span>
                  <span className="font-medium text-foreground">
                    {matricula.apoderado_titular_parentesco}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Teléfono</span>
                  <span className="font-mono text-foreground">
                    {matricula.apoderado_titular_telefono}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Email</span>
                  <span className="text-foreground">
                    {matricula.apoderado_titular_email || "Sin email"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Ocupación</span>
                  <span className="text-foreground">
                    {matricula.apoderado_titular_ocupacion || "No especificada"}
                  </span>
                </div>
              </div>
            </div>

            {/* Apoderado Suplente */}
            {matricula.apoderado_suplente_nombres && (
              <div className="space-y-2 pt-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Apoderado Suplente (Contacto Secundario)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-surface-2/20 p-3 rounded-lg border border-border">
                  <div>
                    <span className="text-muted-foreground block text-[10px]">Nombre Completo</span>
                    <span className="font-medium text-foreground">
                      {matricula.apoderado_suplente_nombres}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px]">RUT</span>
                    <span className="font-mono text-foreground">
                      {matricula.apoderado_suplente_rut || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px]">Teléfono</span>
                    <span className="font-mono text-foreground">
                      {matricula.apoderado_suplente_telefono || "—"}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 6. Autorizaciones y Declaración PEI / RICE / SAE */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <CheckCircle2 className="w-4 h-4 text-primary" />
                6. Autorizaciones y Declaración Institucional
              </h3>
            </div>
            <div className="space-y-2 text-xs">
              {[
                {
                  ok: ficha.autoriza_fotos_videos,
                  label:
                    "Fotografías y videos con fines pedagógicos, artísticos y/o culturales",
                },
                {
                  ok: ficha.autoriza_salidas_pedagogicas,
                  label: "Salidas pedagógicas dentro de la comuna con fines pedagógicos",
                },
                {
                  ok: ficha.autoriza_vacunacion_cesfam,
                  label: "Procesos de vacunación obligatorios por el CESFAM comunal",
                },
                {
                  ok: ficha.autoriza_evaluacion_especialista,
                  label:
                    "Evaluación por especialista (fonoaudiólogo, psicólogo, ed. diferencial)",
                },
                {
                  ok: ficha.declara_adhesion_pei_rice_sae,
                  label:
                    "Declaración de conocimiento y adhesión al PEI, RICE y proceso SAE",
                },
              ].map((a) => (
                <div
                  key={a.label}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-surface-2/40 border border-border"
                >
                  <span className="text-foreground">{a.label}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                      a.ok
                        ? "bg-success/15 text-success"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {a.ok ? "Sí · Autorizado ✓" : "No autorizado"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Columna Derecha: Documentos, Notas y Gestión (1 col) */}
        <div className="space-y-6">
          {/* Documentos Adjuntos */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-foreground">
                <FileCheck2 className="w-4 h-4 text-primary" />
                Documentación ({documentos.length})
              </h3>
            </div>

            <div className="mb-3 p-3 bg-surface-2/50 border border-border rounded-lg space-y-2 text-xs">
              <div className="font-semibold text-foreground">Adjuntar documento</div>
              <div className="flex flex-wrap gap-2 items-center">
                <select
                  value={adjTipo}
                  onChange={(e) => setAdjTipo(e.target.value as typeof adjTipo)}
                  className="bg-surface border border-border rounded-xl px-2 py-1 focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
                  aria-label="Tipo de documento"
                >
                  <option value="nacimiento">Certificado de nacimiento</option>
                  <option value="notas">Certificado de estudios / notas</option>
                  <option value="salud">Informe de salud / PIE</option>
                  <option value="otro">Otro documento</option>
                </select>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={adjSensible || adjTipo === "salud"}
                    disabled={adjTipo === "salud"}
                    onChange={(e) => setAdjSensible(e.target.checked)}
                  />
                  Sensible
                </label>
              </div>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/jpeg,image/png,image/webp,image/heic"
                onChange={(e) => setAdjArchivo(e.target.files?.[0] ?? null)}
                aria-label="Archivo"
              />
              <button
                type="button"
                disabled={!adjArchivo || adjEnCurso}
                onClick={adjuntarDocumento}
                className="px-3 py-1.5 bg-primary text-primary-foreground rounded font-semibold disabled:opacity-50"
              >
                {adjEnCurso ? "Subiendo…" : "Adjuntar"}
              </button>
            </div>

            {documentos.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                No se adjuntaron certificados digitales.
              </p>
            ) : (
              <div className="space-y-3">
                {documentos.map((doc) => {
                  const docColors = {
                    pendiente: "text-warning bg-warning/10 border-warning/30",
                    aprobado: "text-success bg-success/10 border-success/30",
                    rechazado: "text-destructive bg-destructive/10 border-destructive/30",
                  }[doc.estado];

                  return (
                    <div
                      key={doc.id}
                      className="p-3 bg-surface-2/50 border border-border rounded-lg text-xs space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-foreground">
                            {doc.tipo_documento}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                            {doc.nombre_archivo}
                          </div>
                          {(doc as { sensible?: boolean }).sensible && (
                            <span className="inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded border text-destructive bg-destructive/10 border-destructive/30">
                              Sensible
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border capitalize ${docColors}`}
                        >
                          {doc.estado}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-border/50">
                        <button
                          type="button"
                          onClick={() => abrirDocumento(doc.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-semibold"
                        >
                          <Download className="w-3.5 h-3.5" /> Ver / Descargar
                        </button>

                        <div className="flex items-center gap-1">
                          {doc.estado !== "aprobado" && (
                            <button
                              onClick={() =>
                                mutationDocEstado.mutate({
                                  docId: doc.id,
                                  estado: "aprobado",
                                })
                              }
                              title="Aprobar documento"
                              className="p-1 hover:bg-success/20 text-success rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {doc.estado !== "rechazado" && (
                            <button
                              onClick={() =>
                                mutationDocEstado.mutate({
                                  docId: doc.id,
                                  estado: "rechazado",
                                })
                              }
                              title="Rechazar documento"
                              className="p-1 hover:bg-destructive/20 text-destructive rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Observaciones del Apoderado al Registrarse */}
          {comentarioApoderado && (
            <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Comentarios del Apoderado
              </h4>
              <p className="text-xs text-foreground bg-surface-2/40 p-3 rounded-lg border border-border italic">
                "{comentarioApoderado}"
              </p>
            </div>
          )}

          {motivoPublico && (
            <div className="bg-warning/5 border border-warning/30 rounded-xl p-4 text-xs space-y-1">
              <h4 className="font-bold text-warning uppercase tracking-wider text-[11px]">
                Motivo visible para el apoderado
              </h4>
              <p className="text-foreground">{motivoPublico}</p>
            </div>
          )}

          {/* Notas y Observaciones Internas (Colegio) */}
          <div className="bg-surface border border-border rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Notas y Observaciones Internas
              </h4>
              {obsModificada && (
                <span className="text-[10px] text-warning font-semibold">
                  Cambios sin guardar
                </span>
              )}
            </div>

            <textarea
              value={obsInterna}
              onChange={(e) => {
                setObsInterna(e.target.value);
                setObsModificada(true);
              }}
              rows={4}
              placeholder="Escribe notas de secretaría, verificación de antecedentes, compromisos..."
              className="w-full bg-surface-2 border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
            />

            <button
              onClick={() => mutationObs.mutate(obsInterna)}
              disabled={soloLectura || mutationObs.isPending || !obsModificada}
              className="w-full py-2 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg text-xs shadow-sm transition-all disabled:opacity-50"
            >
              {mutationObs.isPending ? "Guardando…" : "Guardar Observaciones"}
            </button>
          </div>
        </div>
      </div>

      {/* MODAL: Aprobar Matrícula */}
      {isApprovingModalOpen && (
        <Dialog open onOpenChange={(abierto) => { if (!abierto) setIsApprovingModalOpen(false); }}>
        <DialogContent ocultarCerrar aria-describedby={undefined} className="bg-surface border border-border rounded-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between">
              <DialogTitle asChild><h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-success" />
                Aprobar y oficializar matrícula
              </h3></DialogTitle>
              <button
                aria-label="Cerrar"
                onClick={() => setIsApprovingModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Antes de oficializar se vuelve a verificar la ficha. Si no hay errores, se asigna el
              correlativo oficial <strong>N° de Matrícula</strong> del año{" "}
              {matricula.periodos_matricula?.anio ?? ""}, se incorpora al estudiante a la nómina del
              curso (sin duplicarlo si ya existe) y queda registrado quién aprobó, con fecha y hora.
            </p>
            {verificacion && !verificacion.ok && (
              <VerificacionPanel resultado={verificacion} />
            )}

            <div className="space-y-3">
              <label className="block text-xs font-semibold text-foreground">
                Asignar a Curso Definitivo:
              </label>
              <select
                value={selectedCursoId}
                onChange={(e) => setSelectedCursoId(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
              >
                <option value="">Seleccione el curso</option>
                {cursos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} {c.nivel ? `(${c.nivel})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsApprovingModalOpen(false)}
                className="px-4 py-2 bg-surface-2 hover:bg-surface-3 text-foreground rounded-lg text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!selectedCursoId || mutationAprobar.isPending}
                onClick={() =>
                  mutationAprobar.mutate({ cursoId: selectedCursoId })
                }
                className="px-5 py-2 bg-success hover:bg-success text-success-foreground rounded-lg text-xs font-bold shadow-md shadow-success/20 disabled:opacity-50"
              >
                {mutationAprobar.isPending ? "Oficializando…" : "Oficializar"}
              </button>
            </div>
          </DialogContent>
      </Dialog>
    )}

      {/* MODAL: Observar Matrícula */}
      {isObservarModalOpen && (
        <Dialog open onOpenChange={(abierto) => { if (!abierto) setIsObservarModalOpen(false); }}>
        <DialogContent ocultarCerrar aria-describedby={undefined} className="bg-surface border border-border rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <DialogTitle asChild><h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-warning" />
                Observar Solicitud de Matrícula
              </h3></DialogTitle>
              <button
                aria-label="Cerrar"
                onClick={() => setIsObservarModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Ingresa el motivo de la observación (documentos faltantes, corrección de RUT,
              etc.). El apoderado podrá visualizar este estado en el portal público.
            </p>

            <textarea
              value={motivoObservacion}
              onChange={(e) => setMotivoObservacion(e.target.value)}
              rows={4}
              placeholder="Ej: Falta adjuntar el Certificado Anual de Estudios del colegio de procedencia..."
              className="w-full bg-surface-2 border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsObservarModalOpen(false)}
                className="px-4 py-2 bg-surface-2 hover:bg-surface-3 text-foreground rounded-lg text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!motivoObservacion.trim() || mutationCambiarEstado.isPending}
                onClick={() =>
                  mutationCambiarEstado.mutate({
                    nuevoEstado: "observada",
                    observacion: motivoObservacion,
                  })
                }
                className="px-4 py-2 bg-warning hover:bg-warning text-warning-foreground rounded-lg text-xs font-bold disabled:opacity-50"
              >
                {mutationCambiarEstado.isPending ? "Guardando…" : "Marcar como Observada"}
              </button>
            </div>
          </DialogContent>
      </Dialog>
    )}

      {verFicha && (
        <FichaMatriculaVista
          matricula={matricula}
          anio={matricula.periodos_matricula?.anio ?? null}
          onClose={() => setVerFicha(false)}
        />
      )}
      {corregir && (
        <CorregirMatriculaDialog
          matricula={matricula as unknown as Record<string, unknown> & { id: string }}
          oficializada={oficializada}
          soloLectura={oficializada ? !permisos.aprobar : !permisos.verificar}
          onClose={() => setCorregir(false)}
        />
      )}
      {/* MODAL: Editar Ficha Completa (Planilla Excel Admisión 2026) */}
      {isEditFichaOpen && editFicha && (
        <Dialog open onOpenChange={(abierto) => { if (!abierto) setIsEditFichaOpen(false); }}>
          <DialogContent
            ocultarCerrar
            aria-describedby={undefined}
            className="bg-surface border border-border rounded-2xl max-w-4xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <DialogTitle asChild>
                  <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Pencil className="w-4 h-4 text-primary" />
                    Editar Ficha de Matrícula — {matricula.estudiante_nombres}{" "}
                    {matricula.estudiante_apellidos}
                  </h3>
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Completa o actualiza los antecedentes de salud, académicos, socioeconómicos, retiro autorizado, padres y autorizaciones.
                </p>
                {oficializada && (
                  <p className="text-xs text-warning mt-1">
                    Matrícula oficializada: se guardan solo los antecedentes de la ficha. Previsión,
                    PIE, procedencia, repitencia, salud declarada y comentario del apoderado se
                    corrigen con «Corregir datos», que registra el valor anterior y el nuevo.
                  </p>
                )}
              </div>
              <button
                aria-label="Cerrar"
                onClick={() => setIsEditFichaOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-6">
              {/* Contacto estudiante */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-foreground mb-1">
                    Fono de Contacto del Estudiante / Hogar
                  </label>
                  <input
                    type="tel"
                    placeholder="Ej. +56 9 8765 4321"
                    value={editFicha.estudiante_telefono}
                    onChange={(e) =>
                      setEditFicha({ ...editFicha, estudiante_telefono: e.target.value })
                    }
                    className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-foreground mb-1">
                    Previsión de Salud
                  </label>
                  <select
                    value={editBase.prevision_salud}
                    onChange={(e) =>
                      setEditBase({ ...editBase, prevision_salud: e.target.value })
                    }
                    className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="FONASA">FONASA</option>
                    <option value="ISAPRE">ISAPRE</option>
                    <option value="DIPRECA / CAPREDENA">DIPRECA / CAPREDENA</option>
                    <option value="Particular / Ninguna">Particular / Ninguna</option>
                  </select>
                </div>
              </div>

              {/* 1. Salud */}
              <div className="space-y-3 pt-4 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  Antecedentes de Salud del Estudiante
                </span>
                <SeccionSaludDetallada ficha={editFicha} onChange={setEditFicha} />
              </div>

              {/* 2. Académicos */}
              <div className="space-y-3 pt-4 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  Antecedentes Académicos del Estudiante
                </span>
                <SeccionAcademica
                  colegioProcedencia={editBase.colegio_procedencia}
                  onChangeColegioProcedencia={(v) =>
                    setEditBase((prev) => ({ ...prev, colegio_procedencia: v }))
                  }
                  repiteGrado={editBase.repite_grado}
                  onChangeRepiteGrado={(v) =>
                    setEditBase((prev) => ({ ...prev, repite_grado: v }))
                  }
                  esPie={editBase.es_pie}
                  onChangeEsPie={(v) =>
                    setEditBase((prev) => ({
                      ...prev,
                      es_pie: v,
                      diagnostico_pie: v ? prev.diagnostico_pie : "",
                    }))
                  }
                  diagnosticoPie={editBase.diagnostico_pie}
                  onChangeDiagnosticoPie={(v) =>
                    setEditBase((prev) => ({ ...prev, diagnostico_pie: v }))
                  }
                  ficha={editFicha}
                  onChangeFicha={setEditFicha}
                />
              </div>

              {/* 3. Socioeconómicos */}
              <div className="space-y-3 pt-4 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  Antecedentes Socioeconómicos del Estudiante
                </span>
                <SeccionSocioeconomica
                  ficha={editFicha}
                  onChange={setEditFicha}
                  prioritario={editBase.prioritario_preferente}
                  onChangePrioritario={(v) =>
                    setEditBase((prev) => ({ ...prev, prioritario_preferente: v }))
                  }
                />
              </div>

              {/* 4. Personas Autorizadas */}
              <div className="pt-4 border-t border-border">
                <SeccionPersonasAutorizadas ficha={editFicha} onChange={setEditFicha} />
              </div>

              {/* 5. Padres */}
              <div className="space-y-3 pt-4 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-primary block">
                  Antecedentes Padres / Tutor Legal
                </span>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <BloqueProgenitor
                    titulo="Datos de la Madre"
                    datos={editFicha.madre}
                    onChange={(madre) => setEditFicha({ ...editFicha, madre })}
                  />
                  <BloqueProgenitor
                    titulo="Datos del Padre"
                    datos={editFicha.padre}
                    onChange={(padre) => setEditFicha({ ...editFicha, padre })}
                  />
                </div>
              </div>

              {/* 6. Autorizaciones */}
              <div className="pt-4 border-t border-border">
                <SeccionAutorizaciones
                  ficha={editFicha}
                  onChange={setEditFicha}
                  nombreColegio={colegioData?.nombre}
                />
              </div>
            </div>

            <div className="sticky bottom-0 z-10 bg-surface/95 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2.5 pt-3 pb-1 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  const ok = exportarFichaMatriculaPDF({
                    colegioNombre: colegioData?.nombre,
                    anio: matricula.periodos_matricula?.anio || 2026,
                    numeroMatricula: matricula.numero_matricula,
                    codigoSeguimiento: matricula.codigo_seguimiento,
                    cursoNombre:
                      matricula.cursos_asignado?.nombre ||
                      matricula.cursos_postula?.nombre ||
                      editFicha.curso_postula_nombre,
                    estudiante: {
                      nombres: matricula.estudiante_nombres,
                      apellidos: matricula.estudiante_apellidos,
                      rut: matricula.estudiante_rut,
                      fecha_nacimiento: matricula.estudiante_fecha_nacimiento,
                      genero: matricula.estudiante_genero,
                      nacionalidad: matricula.estudiante_nacionalidad,
                      direccion: matricula.estudiante_direccion,
                      comuna: matricula.estudiante_comuna,
                    },
                    academico: {
                      colegio_procedencia: editBase.colegio_procedencia,
                      repite_grado: editBase.repite_grado,
                      es_pie: editBase.es_pie,
                      diagnostico_pie: editBase.diagnostico_pie,
                      prioritario_preferente: editBase.prioritario_preferente,
                    },
                    salud: {
                      prevision_salud: editBase.prevision_salud,
                    },
                    apoderadoTitular: {
                      nombres: matricula.apoderado_titular_nombres,
                      apellidos: matricula.apoderado_titular_apellidos,
                      rut: matricula.apoderado_titular_rut,
                      parentesco: matricula.apoderado_titular_parentesco,
                      telefono: matricula.apoderado_titular_telefono,
                      email: matricula.apoderado_titular_email,
                      direccion: matricula.apoderado_titular_direccion,
                      nivel_estudios: matricula.apoderado_titular_nivel_estudios,
                      ocupacion: matricula.apoderado_titular_ocupacion,
                    },
                    apoderadoSuplente: {
                      nombres: matricula.apoderado_suplente_nombres,
                      rut: matricula.apoderado_suplente_rut,
                      telefono: matricula.apoderado_suplente_telefono,
                    },
                    observaciones: comentarioApoderado,
                    ficha: editFicha,
                  });
                  if (!ok) {
                    toast.error(
                      "Habilita las ventanas emergentes en tu navegador para exportar a PDF"
                    );
                  } else {
                    toast.success("Ficha de matrícula generada en PDF");
                  }
                }}
                className="px-4 py-2 bg-surface border border-border hover:bg-surface-2 text-foreground rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4 text-destructive" />
                Exportar PDF
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEditFichaOpen(false)}
                  className="px-4 py-2 bg-surface-2 hover:bg-surface-3 text-foreground rounded-lg text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={mutationGuardarFicha.isPending}
                  onClick={() => mutationGuardarFicha.mutate()}
                  className="px-5 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-bold shadow-sm disabled:opacity-50"
                >
                  {mutationGuardarFicha.isPending ? "Guardando cambios…" : "Guardar Ficha Completa"}
                </button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ========================================================================= */}
      {/* FICHA OFICIAL IMPRIMIBLE (#ficha-matricula-print)                         */}
      {/* Basada íntegramente en la Planilla Excel "FICHA MATRÍCULA ADMISIÓN 2026"  */}
      {/* ========================================================================= */}
      <div
        id="ficha-matricula-print"
        className="hidden print:block text-black bg-white p-6 max-w-[780px] mx-auto text-[8.5pt] font-sans leading-tight"
        style={{ color: "#000" }}
      >
        {/* Cabecera Oficial */}
        <div className="border-b-2 border-black pb-2.5 mb-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {colegioData?.logo_url && (
                <img
                  src={colegioData.logo_url}
                  alt={colegioData.nombre}
                  className="w-12 h-12 object-contain"
                />
              )}
              <div>
                <h2 className="text-base font-bold uppercase tracking-tight text-black">
                  {colegioData?.nombre || "ESCUELA ESTACIÓN NUEVO PORVENIR"}
                </h2>
                <p className="text-[8pt] text-neutral-700">
                  Libro de Matrícula y Registro Escolar Oficial
                </p>
              </div>
            </div>
            <div className="text-center flex-1">
              <div className="text-sm font-bold uppercase tracking-wide border-2 border-black px-3 py-1 bg-neutral-100 inline-block">
                FICHA MATRÍCULA ADMISIÓN {matricula.periodos_matricula?.anio || 2026}
              </div>
            </div>
            <div className="text-right border border-black px-2.5 py-1.5 rounded">
              <div className="text-[7pt] uppercase font-bold text-neutral-700">N° Matrícula</div>
              <div className="text-sm font-bold font-mono text-black">
                {matricula.numero_matricula ? `#${matricula.numero_matricula}` : "PENDIENTE"}
              </div>
              <div className="text-[7pt] font-mono text-neutral-600">
                {matricula.codigo_seguimiento}
              </div>
            </div>
          </div>
          {matricula.estado !== "aprobada" && (
            <p className="mt-1.5 text-center text-[8pt] font-bold uppercase tracking-wide text-black">
              FICHA NO OFICIALIZADA
            </p>
          )}
        </div>

        {/* 1. ANTECEDENTES ESTUDIANTE */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            ANTECEDENTES ESTUDIANTE
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/4">NOMBRE COMPLETO</td>
                <td className="border border-black p-1" colSpan={3}>
                  {matricula.estudiante_nombres} {matricula.estudiante_apellidos}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">RUT</td>
                <td className="border border-black p-1 font-mono w-1/4">
                  {matricula.estudiante_rut || "Sin RUT (IPE)"}
                </td>
                <td className="border border-black p-1 font-bold w-1/4">FECHA NACIMIENTO</td>
                <td className="border border-black p-1">
                  {matricula.estudiante_fecha_nacimiento || "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">DOMICILIO</td>
                <td className="border border-black p-1" colSpan={3}>
                  {matricula.estudiante_direccion || "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">COMUNA</td>
                <td className="border border-black p-1" colSpan={3}>
                  {matricula.estudiante_comuna || "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">FONO CONTACTO</td>
                <td className="border border-black p-1 font-mono">
                  {ficha.estudiante_telefono || matricula.apoderado_titular_telefono || "—"}
                </td>
                <td className="border border-black p-1 font-bold">NACIONALIDAD</td>
                <td className="border border-black p-1">
                  {matricula.estudiante_nacionalidad || "Chilena"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 2. ANTECEDENTES DE SALUD DEL ESTUDIANTE */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            ANTECEDENTES DE SALUD DEL ESTUDIANTE
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/6">EDAD</td>
                <td className="border border-black p-1 w-1/6">
                  {ficha.estudiante_edad || "—"}
                </td>
                <td className="border border-black p-1 font-bold w-1/6">ALERGIAS</td>
                <td className="border border-black p-1 w-1/12 text-center font-bold">
                  {ficha.tiene_alergias ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold w-1/12">¿CUÁL?</td>
                <td className="border border-black p-1">
                  {ficha.tiene_alergias ? ficha.detalle_alergias || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold" colSpan={3}>
                  TOMA ALGÚN MEDICAMENTO
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.toma_medicamento ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">¿CUÁL?</td>
                <td className="border border-black p-1">
                  {ficha.toma_medicamento
                    ? ficha.detalle_medicamento || matricula.medicamentos || "—"
                    : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold" colSpan={3}>
                  ENFERMEDAD CRÓNICA
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.tiene_enfermedad_cronica ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">¿CUÁL?</td>
                <td className="border border-black p-1">
                  {ficha.tiene_enfermedad_cronica ? ficha.detalle_enfermedad_cronica || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold" colSpan={3}>
                  DIAGNÓSTICO MÉDICO
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.tiene_diagnostico_medico ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">¿CUÁL?</td>
                <td className="border border-black p-1">
                  {ficha.tiene_diagnostico_medico ? ficha.detalle_diagnostico_medico || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold" colSpan={3}>
                  IMPEDIMENTO PARA REALIZAR EDUCACIÓN FÍSICA
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.impedimento_ed_fisica ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">MOTIVO</td>
                <td className="border border-black p-1">
                  {ficha.impedimento_ed_fisica ? ficha.motivo_impedimento_ed_fisica || "—" : "—"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 3. ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/3">
                  ESTABLECIMIENTO DE PROCEDENCIA
                </td>
                <td className="border border-black p-1" colSpan={2}>
                  {matricula.colegio_procedencia || "Continuidad en el establecimiento"}
                </td>
                <td className="border border-black p-1 font-bold">CURSO</td>
                <td className="border border-black p-1 font-bold">
                  {matricula.cursos_asignado?.nombre ||
                    matricula.cursos_postula?.nombre ||
                    ficha.curso_postula_nombre ||
                    "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">AÑO DE INGRESO</td>
                <td className="border border-black p-1 font-mono">
                  {ficha.anio_ingreso || "—"}
                </td>
                <td className="border border-black p-1 font-bold" colSpan={2}>
                  ESTUDIANTE NUEVO/A
                </td>
                <td className="border border-black p-1 font-bold text-center">
                  {ficha.es_estudiante_nuevo ? "SÍ" : "NO"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">¿HAS REPETIDO DE CURSO?</td>
                <td className="border border-black p-1 font-bold text-center">
                  {matricula.repite_grado ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">¿CUÁL?</td>
                <td className="border border-black p-1" colSpan={2}>
                  {matricula.repite_grado ? ficha.curso_repetido || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">¿REQUIERE APOYO PIE?</td>
                <td className="border border-black p-1 font-bold text-center">
                  {matricula.es_pie ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">DIAGNÓSTICO</td>
                <td className="border border-black p-1" colSpan={2}>
                  {matricula.es_pie ? matricula.diagnostico_pie || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">ENTREGA CARPETA PIE</td>
                <td className="border border-black p-1 font-bold text-center">
                  {ficha.entrega_carpeta_pie ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">
                  TIENE CREDENCIAL DE DISCAPACIDAD
                </td>
                <td className="border border-black p-1" colSpan={2}>
                  <span className="mr-2">
                    {ficha.credencial_discapacidad === "si" ? "☑" : "☐"} SÍ
                  </span>
                  <span className="mr-2">
                    {ficha.credencial_discapacidad === "no" ? "☑" : "☐"} NO
                  </span>
                  <span>
                    {ficha.credencial_discapacidad === "en_tramite" ? "☑" : "☐"} EN TRÁMITE
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 4. ANTECEDENTES SOCIOECONÓMICOS DEL ESTUDIANTE */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            ANTECEDENTES SOCIOECONÓMICOS DEL ESTUDIANTE
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold w-1/2">
                  REQUIERE MOVILIZACIÓN RURAL POR SUBVENCIÓN DEL ESTADO
                </td>
                <td className="border border-black p-1 text-center font-bold w-12">
                  {ficha.requiere_movilizacion_rural ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold w-16">SECTOR</td>
                <td className="border border-black p-1">
                  {ficha.requiere_movilizacion_rural
                    ? ficha.sector_movilizacion_rural || "—"
                    : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  SE RECONOCE CON ASCENDENCIA INDÍGENA
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.ascendencia_indigena ? "SÍ" : "NO"}
                </td>
                <td className="border border-black p-1 font-bold">¿CUÁL?</td>
                <td className="border border-black p-1">
                  {ficha.ascendencia_indigena ? ficha.pueblo_indigena || "—" : "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  TIENE CERTIFICADO DE CALIDAD INDÍGENA
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {etiquetaEstadoTramite(ficha.certificado_calidad_indigena)}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  EXISTE UN PROCESO JUDICIAL VIGENTE VINCULADO DIRECTAMENTE AL ESTUDIANTE
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  <strong>{ficha.proceso_judicial_vigente ? "SÍ" : "NO"}</strong>
                  {ficha.proceso_judicial_vigente && ficha.detalle_proceso_judicial
                    ? ` — ${ficha.detalle_proceso_judicial}`
                    : ""}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  AL TÉRMINO DE JORNADA ESCOLAR, EL ESTUDIANTE SE RETIRARÁ DEL ESTABLECIMIENTO
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {ficha.modalidad_retiro_jornada || "—"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  CON QUIÉN VIVE EL ESTUDIANTE EN CASA
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {OPCIONES_VIVE_CON.map((op) => (
                    <span key={op} className="mr-2.5">
                      {ficha.vive_con_opciones.includes(op) ? "☑" : "☐"} {op}
                    </span>
                  ))}
                  {ficha.vive_con_opciones.includes("OTRO") && ficha.vive_con_otro
                    ? ` (${ficha.vive_con_otro})`
                    : ""}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">
                  QUÉ MODALIDAD DE ALMUERZO TENDRÁ EL ESTUDIANTE
                </td>
                <td className="border border-black p-1" colSpan={3}>
                  {ficha.modalidad_almuerzo || "—"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 5. PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <thead>
              <tr className="bg-neutral-100">
                <th className="border border-black p-1 text-left w-2/3">NOMBRE COMPLETO</th>
                <th className="border border-black p-1 text-left w-1/3">NÚMERO DE TELÉFONO</th>
              </tr>
            </thead>
            <tbody>
              {personasAutorizadasPrint.map((p, idx) => (
                <tr key={idx}>
                  <td className="border border-black p-1 h-5">{p.nombre || ""}</td>
                  <td className="border border-black p-1 font-mono">{p.telefono || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 6. ANTECEDENTES PADRES / APODERADOS / TUTOR LEGAL */}
        <div className="mb-2.5">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            ANTECEDENTES PADRES / APODERADOS / TUTOR LEGAL
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <thead>
              <tr className="bg-neutral-100">
                <th className="border border-black p-1 text-left w-1/6">CAMPO</th>
                <th className="border border-black p-1 text-left w-5/12">DATOS DE LA MADRE</th>
                <th className="border border-black p-1 text-left w-5/12">DATOS DEL PADRE</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black p-1 font-bold">NOMBRE COMPLETO</td>
                <td className="border border-black p-1">{ficha.madre.nombre_completo || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.nombre_completo || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">RUT</td>
                <td className="border border-black p-1 font-mono">{ficha.madre.rut || "—"}</td>
                <td className="border border-black p-1 font-mono">{ficha.padre.rut || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">FECHA NACIMIENTO</td>
                <td className="border border-black p-1">{ficha.madre.fecha_nacimiento || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.fecha_nacimiento || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">PROFESIÓN U OFICIO</td>
                <td className="border border-black p-1">{ficha.madre.profesion_oficio || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.profesion_oficio || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">NIVEL EDUCACIONAL</td>
                <td className="border border-black p-1">{ficha.madre.nivel_educacional || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.nivel_educacional || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">DIRECCIÓN</td>
                <td className="border border-black p-1">{ficha.madre.direccion || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.direccion || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">TELÉFONO</td>
                <td className="border border-black p-1 font-mono">{ficha.madre.telefono || "—"}</td>
                <td className="border border-black p-1 font-mono">{ficha.padre.telefono || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">CORREO</td>
                <td className="border border-black p-1">{ficha.madre.correo || "—"}</td>
                <td className="border border-black p-1">{ficha.padre.correo || "—"}</td>
              </tr>
              <tr>
                <td className="border border-black p-1 font-bold">APODERADO TITULAR</td>
                <td className="border border-black p-1" colSpan={2}>
                  <strong>
                    {matricula.apoderado_titular_nombres} {matricula.apoderado_titular_apellidos}
                  </strong>{" "}
                  ({matricula.apoderado_titular_parentesco}) · RUN:{" "}
                  <span className="font-mono">{matricula.apoderado_titular_rut}</span> · Fono:{" "}
                  <span className="font-mono">{matricula.apoderado_titular_telefono}</span>
                  {matricula.apoderado_titular_email
                    ? ` · Email: ${matricula.apoderado_titular_email}`
                    : ""}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 7. AUTORIZACIONES Y DECLARACIÓN */}
        <div className="mb-3">
          <div className="bg-neutral-200 font-bold px-2 py-0.5 text-[8.5pt] border border-black uppercase">
            AUTORIZACIONES
          </div>
          <table className="w-full border-collapse border border-black text-[8pt]">
            <tbody>
              <tr>
                <td className="border border-black p-1">
                  ACEPTO Y AUTORIZO QUE SE TOMEN FOTOGRAFÍAS Y VIDEOS CON FINES PEDAGÓGICOS,
                  ARTÍSTICOS Y/O CULTURALES
                </td>
                <td className="border border-black p-1 text-center font-bold w-14">
                  {ficha.autoriza_fotos_videos ? "☑ SÍ" : "☐ NO"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1">
                  AUTORIZO QUE MI PUPILO PARTICIPE EN SALIDAS PEDAGÓGICAS DENTRO DE LA COMUNA, CON
                  FINES PEDAGÓGICOS
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.autoriza_salidas_pedagogicas ? "☑ SÍ" : "☐ NO"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1">
                  AUTORIZO QUE MI PUPILO PARTICIPE DE LOS PROCESOS DE VACUNACIÓN OBLIGATORIOS POR EL
                  CESFAM COMUNAL
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.autoriza_vacunacion_cesfam ? "☑ SÍ" : "☐ NO"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1">
                  AUTORIZO QUE UN ESPECIALISTA (FONOAUDIÓLOGO, PSICÓLOGO, ED. DIFERENCIAL) APLIQUE
                  ALGUNA EVALUACIÓN NECESARIA
                </td>
                <td className="border border-black p-1 text-center font-bold">
                  {ficha.autoriza_evaluacion_especialista ? "☑ SÍ" : "☐ NO"}
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 text-[7.5pt] text-justify" colSpan={2}>
                  <strong>
                    {ficha.declara_adhesion_pei_rice_sae ? "☑ " : "☐ "}
                    DECLARO RECIBIR, CONOCER Y ADHERIRME AL PROYECTO EDUCATIVO INSTITUCIONAL (PEI),
                    REGLAMENTO INTERNO DE CONVIVENCIA ESCOLAR (RICE), Y EL PROCESO DE POSTULACIÓN
                    COMO ESTUDIANTE NUEVO AL ESTABLECIMIENTO EDUCACIONAL, COMO ES EL CASO DEL
                    SISTEMA DE ADMISIÓN ESCOLAR (SAE).
                  </strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Cuadro de Firmas (NOMBRE APODERADO / FIRMA APODERADO), como el pie de la planilla:
            dos recuadros, el derecho en blanco para la firma manuscrita. */}
        <div className="grid grid-cols-2 border border-black text-[8.5pt] break-inside-avoid mt-3">
          <div className="border-r border-black p-2 flex flex-col justify-between min-h-[30mm]">
            <div className="pt-2">
              <p className="font-bold uppercase">
                {ficha.nombre_apoderado_firma ||
                  `${matricula.apoderado_titular_nombres} ${matricula.apoderado_titular_apellidos}`}
              </p>
              {matricula.apoderado_titular_rut && (
                <p className="font-mono text-[7.5pt]">RUN: {matricula.apoderado_titular_rut}</p>
              )}
            </div>
            <p className="text-[7.5pt] font-bold uppercase">NOMBRE APODERADO</p>
          </div>
          <div className="p-2 flex flex-col justify-end min-h-[30mm]">
            <div className="border-t border-black mx-3 mb-1" />
            <p className="text-[7.5pt] font-bold uppercase">FIRMA APODERADO</p>
          </div>
        </div>

        <div className="text-center text-[7pt] text-neutral-500 mt-4 pt-1.5 border-t border-neutral-300">
          Documento generado por HorarioES — Fecha de emisión:{" "}
          {new Date().toLocaleDateString("es-CL")} {new Date().toLocaleTimeString("es-CL")}
        </div>
      </div>
    </div>
  );
}
