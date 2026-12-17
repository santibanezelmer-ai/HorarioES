import { createFileRoute, useParams, Link } from "@tanstack/react-router";
import { enParalelo } from "@/lib/concurrencia";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  GraduationCap,
  ClipboardCheck,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Upload,
  FileText,
  User,
  ShieldCheck,
  HeartPulse,
  BookOpen,
  ArrowRight,
  ArrowLeft,
  Printer,
  Sparkles,
  Phone,
  Mail,
  MapPin,
  Calendar,
  X,
  FileCheck2,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getColegioBySlug } from "@/lib/tenant.functions";
import { estadoPortalMatricula } from "@/lib/portal-matricula.functions";
import {
  evaluarEstadoPeriodo,
  fechaHoyChileISO,
  formatearFechaCL,
} from "@/lib/periodos-matricula.shared";
import { validateRut, formatRut } from "@/lib/rut";
import type { MatriculaEstado } from "@/lib/matricula.types";
import {
  confirmarDocumentosPostulacion,
  consultarSeguimientoPostulacion,
  enviarPostulacion,
} from "@/lib/matricula-publica.functions";
import type { ResultadoDocumento, TipoDocumentoPublico } from "@/lib/matricula-publica.shared";
import { MIMES_PERMITIDOS, TAMANO_MAXIMO_DOCUMENTO } from "@/lib/matricula-documentos.shared";
import { firmaCoincide } from "@/lib/firma-archivos.shared";
import {
  calcularEdadDesdeFecha,
  construirOpcionesCursoMatricula,
  crearFichaExtendidaVacia,
  resolverCursoSeleccionado,
  resumirSaludLegado,
  resumirViveCon,
  type FichaMatriculaExtendida,
} from "@/lib/ficha-matricula-datos";
import { exportarFichaMatriculaPDF } from "@/lib/ficha-matricula-pdf";
import {
  BloqueProgenitor,
  SeccionAcademica,
  SeccionAutorizaciones,
  SeccionPersonasAutorizadas,
  SeccionSaludDetallada,
  SeccionSocioeconomica,
} from "@/components/FichaMatriculaSecciones";

export const Route = createFileRoute("/c/$slug/matricula")({
  head: () => ({ meta: [{ title: "Portal de Matrícula — HorarioES" }] }),
  component: PublicMatriculaPortal,
});

const ESTADO_INFO: Record<
  MatriculaEstado,
  { label: string; desc: string; bg: string; text: string; border: string; icon: any }
> = {
  borrador: {
    label: "Borrador",
    desc: "La solicitud aún no ha sido enviada al establecimiento.",
    bg: "bg-neutral-500/10",
    text: "text-neutral-500",
    border: "border-neutral-500/30",
    icon: Clock,
  },
  solicitada: {
    label: "Solicitud Recibida",
    desc: "Tu solicitud ha sido ingresada con éxito y está en lista de espera para revisión administrativa.",
    bg: "bg-info/10",
    text: "text-info",
    border: "border-info/30",
    icon: Sparkles,
  },
  en_revision: {
    label: "En Revisión por Secretaría",
    desc: "El equipo directivo y secretaría están verificando los antecedentes y documentación.",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
    icon: Clock,
  },
  observada: {
    label: "Solicitud Observada",
    desc: "Se requiere subsanar información o aportar documentos adicionales según se detalla a continuación.",
    bg: "bg-warning/10",
    text: "text-warning",
    border: "border-warning/30",
    icon: AlertTriangle,
  },
  verificada: {
    label: "Antecedentes Verificados",
    desc: "Los antecedentes fueron revisados sin observaciones. La matrícula está pendiente de oficialización por el establecimiento.",
    bg: "bg-info/10",
    text: "text-info",
    border: "border-info/30",
    icon: CheckCircle2,
  },
  aprobada: {
    label: "¡Matrícula Aprobada y Oficializada!",
    desc: "El estudiante se encuentra formalmente matriculado e inscrito en los registros oficiales del establecimiento.",
    bg: "bg-success/10",
    text: "text-success",
    border: "border-success/30",
    icon: CheckCircle2,
  },
  rechazada: {
    label: "Solicitud No Aceptada",
    desc: "La solicitud no pudo ser aprobada por falta de cupos o incumplimiento de requisitos.",
    bg: "bg-destructive/10",
    text: "text-destructive",
    border: "border-destructive/30",
    icon: X,
  },
  retirada: {
    label: "Matrícula Retirada",
    desc: "El estudiante ha sido dado de baja o retirado a petición del apoderado.",
    bg: "bg-slate-500/10",
    text: "text-slate-400",
    border: "border-slate-500/30",
    icon: Info,
  },
};

// v7 (R2): mensajes para cada resultado de crear_postulacion_publica.
const MENSAJE_ENVIO: Record<string, string> = {
  documentos_no_disponibles:
    "La recepción de documentos en línea no está disponible. Envía la solicitud sin adjuntos y preséntalos en Secretaría.",
  documentos_invalidos: "Algún documento no es válido (tipo, formato o tamaño).",
  colegio_no_disponible: "El establecimiento no está recibiendo postulaciones en línea.",
  sin_periodo: "El período de matrícula no se encuentra habilitado en este establecimiento.",
  curso_invalido: "El curso seleccionado no es válido.",
  datos_invalidos: "Revisa los datos obligatorios, los RUT y la fecha de nacimiento.",
  limitado: "Se alcanzó el máximo de envíos desde esta conexión. Intenta nuevamente en una hora.",
};

const NOMBRE_DOCUMENTO: Record<TipoDocumentoPublico, string> = {
  nacimiento: "Certificado de nacimiento",
  notas: "Certificado de estudios / notas",
  salud: "Informe de salud / PIE",
};

const ESTADO_DOCUMENTO: Record<ResultadoDocumento, { texto: string; ok: boolean }> = {
  registrado: { texto: "Recibido", ok: true },
  pendiente: { texto: "Recibido, en verificación", ok: true },
  revision: { texto: "Recibido, en revisión por el establecimiento", ok: true },
  rechazado: {
    texto: "No válido: el archivo no corresponde al formato o tamaño declarado",
    ok: false,
  },
  no_subido: { texto: "No se pudo adjuntar", ok: false },
};

const ACCEPT_DOCUMENTOS = ".pdf,.jpg,.jpeg,.png,.webp,.heic," + MIMES_PERMITIDOS.join(",");

/** Validación previa en el navegador (la definitiva la hace el servidor con el archivo completo). */
async function validarArchivo(file: File): Promise<string | null> {
  if (!(MIMES_PERMITIDOS as readonly string[]).includes(file.type)) {
    return "Formato no permitido. Usa PDF, JPEG, PNG, WebP o HEIC.";
  }
  if (file.size < 1 || file.size > TAMANO_MAXIMO_DOCUMENTO) {
    return "Cada archivo debe pesar como máximo 10 MB.";
  }
  const cabecera = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!firmaCoincide(cabecera, file.type)) {
    return "El contenido del archivo no corresponde a su formato.";
  }
  return null;
}

function PublicMatriculaPortal() {
  const { slug } = useParams({ from: "/c/$slug/matricula" });
  const [activeTab, setActiveTab] = useState<"formulario" | "seguimiento">("formulario");

  // Consulta de seguimiento
  const [trackingCodeInput, setTrackingCodeInput] = useState("");
  const [trackingRutInput, setTrackingRutInput] = useState("");
  // v7 (R2): el seguimiento exige código + RUT del estudiante (D1); n fuerza una nueva consulta.
  const [consulta, setConsulta] = useState<{ codigo: string; rut: string; n: number } | null>(null);

  // Formulario multi-pasos (1 a 7, siguiendo el orden exacto de la planilla Excel)
  const [paso, setPaso] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);
  const [successMatricula, setSuccessMatricula] = useState<any | null>(null);
  const [hpField, setHpField] = useState("");

  // Datos del Formulario
  const [formData, setFormData] = useState({
    // Estudiante
    estudiante_nombres: "",
    estudiante_apellidos: "",
    estudiante_rut: "",
    estudiante_fecha_nacimiento: "",
    estudiante_genero: "femenino",
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "",
    estudiante_comuna: "",
    estudiante_region: "Región Metropolitana",
    estudiante_vive_con: "Ambos padres",

    // Salud & PIE
    prevision_salud: "FONASA",
    es_pie: false,
    diagnostico_pie: "",
    alergias_enfermedades: "",
    medicamentos: "",

    // Académico
    curso_postula_id: "",
    colegio_procedencia: "",
    repite_grado: false,
    prioritario_preferente: false,

    // Apoderado Titular
    apoderado_titular_nombres: "",
    apoderado_titular_apellidos: "",
    apoderado_titular_rut: "",
    apoderado_titular_parentesco: "Madre",
    apoderado_titular_telefono: "",
    apoderado_titular_email: "",
    apoderado_titular_direccion: "",
    apoderado_titular_nivel_estudios: "Educación Media Completa",
    apoderado_titular_ocupacion: "",

    // Apoderado Suplente
    apoderado_suplente_nombres: "",
    apoderado_suplente_rut: "",
    apoderado_suplente_telefono: "",
    apoderado_suplente_parentesco: "Padre",
    apoderado_suplente_email: "",

    // Observaciones
    observaciones_apoderado: "",
  });

  // Datos extendidos de la Ficha Oficial de Matrícula (Planilla Excel Admisión 2026)
  const [fichaExtendida, setFichaExtendida] = useState<FichaMatriculaExtendida>(() =>
    crearFichaExtendidaVacia(2026)
  );

  // Copiar datos de Madre o Padre al Apoderado Titular
  const copiarProgenitorATitular = (rol: "Madre" | "Padre") => {
    const src = rol === "Madre" ? fichaExtendida.madre : fichaExtendida.padre;
    const partes = src.nombre_completo.trim().split(/\s+/).filter(Boolean);
    const nombres = partes.length > 2 ? partes.slice(0, 2).join(" ") : partes[0] || "";
    const apellidos = partes.length > 2 ? partes.slice(2).join(" ") : partes.slice(1).join(" ");
    setFormData((prev) => ({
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
      setFichaExtendida((prev) => ({
        ...prev,
        nombre_apoderado_firma: src.nombre_completo.trim(),
      }));
    }
    toast.success(`Datos de ${rol} copiados al Apoderado Titular`);
  };

  // Archivos adjuntos
  const [filesToUpload, setFilesToUpload] = useState<{
    nacimiento: File | null;
    notas: File | null;
    salud: File | null;
  }>({
    nacimiento: null,
    notas: null,
    salud: null,
  });

  // 1. Cargar colegio por slug
  const { data: colegio, isLoading: loadingColegio } = useQuery({
    queryKey: ["colegio-slug", slug],
    queryFn: () => getColegioBySlug({ data: { slug } }),
  });

  const colegioId = colegio?.id;

  // v7 (R2, B1): modo mantenimiento. Si el estado no se puede leer, el portal falla cerrado.
  const { data: estadoPortal, isFetched: estadoPortalLeido } = useQuery({
    queryKey: ["estado-portal-matricula", slug],
    enabled: !!colegioId,
    retry: false,
    queryFn: async () => {
      try {
        return await estadoPortalMatricula({ data: { slug } });
      } catch {
        return null;
      }
    },
  });

  // 2. Cargar período de matrícula activo del colegio
  const { data: periodoActivo, isFetched: periodoCargado } = useQuery({
    queryKey: ["periodo-activo", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data } = await supabase
        .from("periodos_matricula")
        .select("*")
        .eq("colegio_id", colegioId!)
        .eq("activo", true)
        .order("anio", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
  });

  const fmtFechaCL = (iso: string | null | undefined) => formatearFechaCL(iso);
  const estadoVigenciaPortal: "cargando" | "cerrado" | "programado" | "vencido" | "abierto" =
    !periodoCargado
      ? "cargando"
      : evaluarEstadoPeriodo(periodoActivo, fechaHoyChileISO());

  // 3. Cursos del colegio
  const { data: cursos = [] } = useQuery({
    queryKey: ["cursos-publicos", colegioId],
    enabled: !!colegioId,
    queryFn: async () => {
      const { data } = await supabase
        .from("cursos")
        .select("id, nombre, nivel")
        .eq("colegio_id", colegioId!)
        .order("nombre", { ascending: true });
      return data || [];
    },
  });

  const opcionesCursoMatricula = construirOpcionesCursoMatricula(cursos);

  // 4. Seguimiento (R2): función de servidor con límites HMAC; responde solo datos mínimos.
  const {
    data: trackingRespuesta,
    isLoading: loadingTracking,
    isError: trackingError,
  } = useQuery({
    queryKey: ["tracking-matricula", slug, consulta?.codigo, consulta?.rut, consulta?.n],
    enabled: !!consulta,
    retry: false,
    staleTime: 0,
    queryFn: () =>
      consultarSeguimientoPostulacion({
        data: { slug, codigo: consulta!.codigo, rut: consulta!.rut },
      }),
  });
  const trackingResult = trackingRespuesta?.resultado === "ok" ? trackingRespuesta.datos : null;

  // Mutación (R2): envío por función de servidor, subida con URL firmada y confirmación.
  // El navegador no inserta en tablas ni sube a rutas propias: la base genera las rutas.
  const mutationSubmit = useMutation({
    mutationFn: async () => {
      if (!periodoActivo) {
        throw new Error(
          "El período de matrícula no se encuentra habilitado en este establecimiento actualmente."
        );
      }
      if (!formData.estudiante_nombres.trim() || !formData.estudiante_apellidos.trim()) {
        throw new Error("Por favor completa los nombres y apellidos del estudiante.");
      }
      if (!formData.apoderado_titular_nombres.trim() || !formData.apoderado_titular_telefono.trim()) {
        throw new Error("Por favor completa los datos de contacto del apoderado titular.");
      }
      if (!validateRut(formData.apoderado_titular_rut)) {
        throw new Error("El RUT del apoderado titular no es válido.");
      }
      if (fichaExtendida.opta_religion === "") {
        throw new Error("Indica si el estudiante optará a clases de religión (Sí o No).");
      }
      if (!fichaExtendida.declara_adhesion_pei_rice_sae) {
        throw new Error(
          "Debes marcar la declaración de conocimiento y adhesión al PEI, RICE y proceso SAE para enviar la matrícula."
        );
      }

      const { cursoId: cursoDbId, label: cursoLabel } = resolverCursoSeleccionado(
        formData.curso_postula_id,
        opcionesCursoMatricula
      );

      const fichaFinal: FichaMatriculaExtendida = {
        ...fichaExtendida,
        curso_postula_nombre: cursoLabel || fichaExtendida.curso_postula_nombre,
        estudiante_edad:
          fichaExtendida.estudiante_edad.trim() ||
          calcularEdadDesdeFecha(formData.estudiante_fecha_nacimiento),
        nombre_apoderado_firma:
          fichaExtendida.nombre_apoderado_firma.trim() ||
          `${formData.apoderado_titular_nombres} ${formData.apoderado_titular_apellidos}`.trim(),
      };

      const datosCompletos = {
        ...formData,
        curso_postula_id: cursoDbId ?? "",
        estudiante_vive_con:
          fichaFinal.vive_con_opciones.length > 0
            ? resumirViveCon(fichaFinal.vive_con_opciones, fichaFinal.vive_con_otro)
            : formData.estudiante_vive_con,
        alergias_enfermedades:
          resumirSaludLegado(fichaFinal) || formData.alergias_enfermedades,
        medicamentos: fichaFinal.toma_medicamento
          ? fichaFinal.detalle_medicamento.trim() || "Sí"
          : "",
        datos_ficha: fichaFinal,
      };

      // Documentos: validación previa (MIME, tamaño y firma de formato)
      const adjuntos: Array<{ tipo: TipoDocumentoPublico; file: File }> = [];
      for (const tipo of ["nacimiento", "notas", "salud"] as const) {
        const file = filesToUpload[tipo];
        if (!file) continue;
        const problema = await validarArchivo(file);
        if (problema) throw new Error(`${NOMBRE_DOCUMENTO[tipo]}: ${problema}`);
        adjuntos.push({ tipo, file });
      }

      const r = await enviarPostulacion({
        data: {
          slug,
          hp: hpField,
          datos: datosCompletos,
          documentos: adjuntos.map(({ tipo, file }) => ({
            tipo,
            mime: file.type as (typeof MIMES_PERMITIDOS)[number],
            tamano: file.size,
            nombre: file.name.slice(0, 150) || "documento",
          })),
        },
      });
      if (r.resultado !== "ok") {
        if (r.resultado === "mantenimiento") {
          throw new Error(
            ("mensaje" in r && r.mensaje) ||
              "Las postulaciones en línea están temporalmente suspendidas. Contacta al establecimiento.",
          );
        }
        throw new Error(MENSAJE_ENVIO[r.resultado] ?? "No fue posible enviar la solicitud.");
      }

      // Subida de cada documento a su URL firmada (sin upsert) y confirmación con el ticket
      const documentos: Partial<Record<TipoDocumentoPublico, ResultadoDocumento>> = {};
      for (const t of r.sin_firma) documentos[t] = "no_subido";
      let subidos = 0;
      // Hasta 3 archivos en paralelo (antes, uno tras otro)
      await enParalelo(r.subidas, 3, async (s) => {
        const file = adjuntos.find((a) => a.tipo === s.tipo)?.file;
        if (!file) return;
        const up = await supabase.storage
          .from("matriculas")
          .uploadToSignedUrl(s.ruta, s.token, file, { contentType: file.type });
        if (up.error) documentos[s.tipo] = "no_subido";
        else subidos++;
      });
      if (r.ticket && subidos > 0) {
        try {
          const conf = await confirmarDocumentosPostulacion({ data: { slug, ticket: r.ticket } });
          for (const [tipo, estado] of Object.entries(conf)) {
            if (estado) documentos[tipo as TipoDocumentoPublico] = estado;
          }
        } catch {
          // Sin respuesta: los archivos ya subidos los rescata el mantenimiento programado.
        }
        for (const s of r.subidas) documentos[s.tipo] ??= "pendiente";
      }

      return {
        codigo_seguimiento: r.codigo_seguimiento,
        estudiante_nombres: formData.estudiante_nombres.trim(),
        estudiante_apellidos: formData.estudiante_apellidos.trim(),
        estudiante_rut: formData.estudiante_rut.trim(),
        seguimiento_en_linea: r.seguimiento_en_linea,
        documentos,
      };
    },
    onSuccess: (data) => {
      setSuccessMatricula(data);
      toast.success("¡Solicitud de matrícula enviada con éxito!");
      if (Object.values(data.documentos).some((e) => e && !ESTADO_DOCUMENTO[e].ok)) {
        toast.warning(
          "Algunos documentos no se pudieron adjuntar. Preséntalos directamente en Secretaría.",
        );
      }
    },
    onError: (err: unknown) => {
      const m = err instanceof Error ? err.message : "";
      // Errores de validación del servidor (Zod) no se muestran en crudo
      toast.error(
        !m || m.trim().startsWith("[") || m.trim().startsWith("{")
          ? "Revisa los datos del formulario e inténtalo nuevamente."
          : m,
      );
    },
  });

  const handleSearchTracking = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingCodeInput.trim() || !trackingRutInput.trim()) {
      toast.error("Ingresa el código de seguimiento y el RUN del estudiante");
      return;
    }
    setConsulta({
      codigo: trackingCodeInput.trim(),
      rut: trackingRutInput.trim(),
      n: Date.now(),
    });
  };

  if (loadingColegio) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        <p className="text-sm text-muted-foreground">Cargando portal de matrícula…</p>
      </div>
    );
  }

  if (!colegio) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold mb-2">Establecimiento no encontrado</h1>
        <p className="text-sm text-muted-foreground mb-6">
          La dirección web ingresada no corresponde a un colegio registrado en HorarioES.
        </p>
        <Link
          to="/"
          className="px-4 py-2 bg-primary text-primary-foreground font-semibold rounded-lg text-sm"
        >
          Ir al Inicio
        </Link>
      </div>
    );
  }

  if (estadoPortalLeido && !estadoPortal) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold mb-2">{colegio.nombre}</h1>
        <p className="text-sm text-muted-foreground max-w-md">
          El portal de matrícula no está disponible en este momento. Intenta más tarde o contacta al
          establecimiento.
        </p>
      </div>
    );
  }

  if (estadoPortal?.modo === "mantenimiento") {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold mb-2">{colegio.nombre}</h1>
        <p className="text-sm text-muted-foreground max-w-md">
          {estadoPortal.mensaje ||
            "Las postulaciones en línea están temporalmente suspendidas. Contacta al establecimiento."}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary/30 flex flex-col">
      {/* Encabezado Institucional */}
      <header className="border-b border-border bg-surface/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            {colegio.logo_url ? (
              <img
                src={colegio.logo_url}
                alt={colegio.nombre}
                className="w-10 h-10 object-contain rounded-lg bg-surface-2 p-1 border border-border"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-primary text-base">
                {colegio.nombre.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-base font-bold text-foreground leading-tight">
                {colegio.nombre}
              </h1>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-primary" />
                Portal Oficial de Matrícula {periodoActivo?.anio || 2026}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/c/$slug/login"
              params={{ slug }}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-3 py-1.5 rounded-lg border border-border hover:bg-surface-2"
            >
              Acceso Funcionarios
            </Link>
          </div>
        </div>
      </header>

      {/* Contenido Principal */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {/* Banner de pestañas */}
        <div className="flex items-center justify-center mb-8">
          <div className="bg-surface-2/80 p-1 rounded-xl border border-border inline-flex">
            <button
              onClick={() => setActiveTab("formulario")}
              className={`px-5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === "formulario"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              Nueva Matrícula
            </button>
            <button
              onClick={() => setActiveTab("seguimiento")}
              className={`px-5 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === "seguimiento"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Search className="w-4 h-4" />
              Consultar Estado
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* SECCIÓN 1: FORMULARIO DE MATRÍCULA                                        */}
        {/* ========================================================================= */}
        {activeTab === "formulario" && (
          <div>
            {/* Pantalla de Éxito si ya envió */}
            {successMatricula ? (
              <div className="bg-surface border border-border rounded-2xl p-8 max-w-2xl mx-auto text-center space-y-6 shadow-xl animate-in zoom-in-95">
                <div className="w-16 h-16 rounded-full bg-success/10 border border-success/30 text-success flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl font-bold tracking-tight text-foreground">
                    ¡Solicitud de Matrícula Recibida!
                  </h2>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Los antecedentes de{" "}
                    <strong className="text-foreground">
                      {successMatricula.estudiante_nombres} {successMatricula.estudiante_apellidos}
                    </strong>{" "}
                    fueron enviados exitosamente al equipo de secretaría de {colegio.nombre}.
                  </p>
                </div>

                {Object.keys(successMatricula.documentos ?? {}).length > 0 && (
                  <ul className="max-w-md mx-auto text-left text-xs space-y-1.5">
                    {(
                      Object.entries(successMatricula.documentos) as Array<
                        [TipoDocumentoPublico, ResultadoDocumento]
                      >
                    ).map(([tipo, estado]) => (
                      <li
                        key={tipo}
                        className={`flex items-start gap-2 ${
 ESTADO_DOCUMENTO[estado].ok ? "text-foreground": "text-warning"
 }`}
                      >
                        {ESTADO_DOCUMENTO[estado].ok ? (
                          <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          <strong>{NOMBRE_DOCUMENTO[tipo]}:</strong>{" "}
                          {ESTADO_DOCUMENTO[estado].texto}
                          {!ESTADO_DOCUMENTO[estado].ok &&
                            ". Preséntalo directamente en Secretaría."}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Código de Seguimiento */}
                <div className="bg-surface-2 border-2 border-dashed border-primary/40 rounded-xl p-5 max-w-sm mx-auto space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                    Tu Código de Seguimiento
                  </span>
                  <div className="text-2xl font-mono font-bold text-primary tracking-wider">
                    {successMatricula.codigo_seguimiento}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {successMatricula.seguimiento_en_linea
                      ? "Guarda este código: junto con el RUN del estudiante te permite consultar el avance de la matrícula."
                      : "Guarda este código. Como no indicaste el RUN del estudiante, el estado se consulta directamente en el establecimiento."}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  {successMatricula.seguimiento_en_linea && (
                    <button
                      onClick={() => {
                        setTrackingCodeInput(successMatricula.codigo_seguimiento);
                        setTrackingRutInput(successMatricula.estudiante_rut);
                        setConsulta({
                          codigo: successMatricula.codigo_seguimiento,
                          rut: successMatricula.estudiante_rut,
                          n: Date.now(),
                        });
                        setActiveTab("seguimiento");
                      }}
                      className="w-full sm:w-auto px-5 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center justify-center gap-2"
                    >
                      <Search className="w-4 h-4" /> Ver Estado en Vivo
                    </button>
                  )}
                  <button
                    onClick={() => window.print()}
                    className="w-full sm:w-auto px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs border border-border flex items-center justify-center gap-2"
                  >
                    <Printer className="w-4 h-4" /> Imprimir Comprobante
                  </button>
                </div>
              </div>
            ) : estadoVigenciaPortal === "cerrado" ||
              estadoVigenciaPortal === "programado" ||
              estadoVigenciaPortal === "vencido" ? (
              <div className="bg-surface border border-border rounded-2xl p-8 max-w-xl mx-auto text-center space-y-5 shadow-sm">
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto ${
                    estadoVigenciaPortal === "programado"
                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {estadoVigenciaPortal === "programado" ? (
                    <Clock className="w-7 h-7" />
                  ) : (
                    <Calendar className="w-7 h-7" />
                  )}
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-bold text-foreground">
                    {estadoVigenciaPortal === "programado"
                      ? `El proceso de matrícula abre el ${fmtFechaCL(periodoActivo?.fecha_inicio)}`
                      : estadoVigenciaPortal === "vencido"
                      ? `El plazo de matrícula cerró el ${fmtFechaCL(periodoActivo?.fecha_fin)}`
                      : "Proceso de Matrícula Cerrado"}
                  </h2>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    {estadoVigenciaPortal === "programado"
                      ? `El período "${periodoActivo?.nombre}" está programado para iniciar el ${fmtFechaCL(periodoActivo?.fecha_inicio)}${
                          periodoActivo?.fecha_fin
                            ? ` y finalizar el ${fmtFechaCL(periodoActivo.fecha_fin)}`
                            : ""
                        }.`
                      : estadoVigenciaPortal === "vencido"
                      ? `El período "${periodoActivo?.nombre}" finalizó su recepción de postulaciones en línea. Para casos especiales, comunícate directamente con Secretaría.`
                      : `${colegio.nombre} no tiene un período de matrículas abierto en este momento. Si ya enviaste una solicitud, puedes consultar su estado en la pestaña "Consultar Estado".`}
                  </p>
                  {periodoActivo?.instrucciones && estadoVigenciaPortal === "programado" && (
                    <div className="mt-3 p-3 rounded-xl bg-surface-2 border border-border text-xs text-left text-muted-foreground">
                      <strong className="text-foreground block mb-1">Instrucciones:</strong>
                      {periodoActivo.instrucciones}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("seguimiento")}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-surface-2 hover:bg-surface-3 border border-border text-foreground transition-colors"
                >
                  <Search className="w-3.5 h-3.5" />
                  Consultar una postulación existente
                </button>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-8">
                {periodoActivo && (periodoActivo.fecha_fin || periodoActivo.instrucciones) && (
                  <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex items-start gap-3 text-xs">
                    <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-semibold text-foreground">
                        {periodoActivo.nombre}
                        {periodoActivo.fecha_fin && (
                          <span className="font-normal text-muted-foreground">
                            {" "}· Postulaciones abiertas hasta el{" "}
                            <strong className="text-foreground">
                              {fmtFechaCL(periodoActivo.fecha_fin)}
                            </strong>
                          </span>
                        )}
                      </div>
                      {periodoActivo.instrucciones && (
                        <p className="text-muted-foreground">{periodoActivo.instrucciones}</p>
                      )}
                    </div>
                  </div>
                )}
                {/* Stepper Header — 7 secciones exactas de la Planilla Excel (todas clicables) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {[
                    { num: 1 as const, label: "Estudiante", icon: User },
                    { num: 2 as const, label: "Salud", icon: HeartPulse },
                    { num: 3 as const, label: "Académicos", icon: BookOpen },
                    { num: 4 as const, label: "Socioeconómicos", icon: MapPin },
                    { num: 5 as const, label: "Retiro", icon: ClipboardCheck },
                    { num: 6 as const, label: "Padres / Apod.", icon: ShieldCheck },
                    { num: 7 as const, label: "Autorizaciones", icon: FileCheck2 },
                  ].map((s) => {
                    const StepIcon = s.icon;
                    const isActive = paso === s.num;
                    const isDone = paso > s.num;

                    return (
                      <button
                        key={s.num}
                        type="button"
                        onClick={() => setPaso(s.num)}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                          isActive
                            ? "bg-primary/10 border-primary text-primary shadow-sm"
                            : isDone
                            ? "bg-surface-2 border-border text-foreground hover:bg-surface-3"
                            : "bg-surface border-border/70 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <StepIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-[10px] font-bold uppercase tracking-wider">
                            {s.num}/7
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold truncate">{s.label}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Contenedor del Formulario */}
                <div className="bg-surface border border-border rounded-2xl p-6 sm:p-8 shadow-sm relative">
                  {/* Honeypot invisible para protección contra bots */}
                  <input
                    type="text"
                    name="website_protection_hp"
                    tabIndex={-1}
                    autoComplete="off"
                    value={hpField}
                    onChange={(e) => setHpField(e.target.value)}
                    style={{ position: "absolute", left: "-9999px", opacity: 0, height: 0, width: 0 }}
                    aria-hidden="true"
                  />
                  {/* PASO 1: ESTUDIANTE */}
                  {paso === 1 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <User className="w-5 h-5 text-primary" />
                          Paso 1: Identificación del Estudiante
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Ingresa los datos del alumno tal como figuran en su Cédula de Identidad o Certificado de Nacimiento.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Nombres del estudiante *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Ej. Lucas Andrés"
                            value={formData.estudiante_nombres}
                            onChange={(e) =>
                              setFormData({ ...formData, estudiante_nombres: e.target.value })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Apellidos *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Ej. Silva Morales"
                            value={formData.estudiante_apellidos}
                            onChange={(e) =>
                              setFormData({ ...formData, estudiante_apellidos: e.target.value })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5 flex items-center justify-between">
                            <span>RUN del estudiante (o IPE) *</span>
                            {formData.estudiante_rut && validateRut(formData.estudiante_rut) && (
                              <span className="text-[10px] text-success font-bold">RUT Válido ✓</span>
                            )}
                            {formData.estudiante_rut && !validateRut(formData.estudiante_rut) && formData.estudiante_rut.length >= 7 && (
                              <span className="text-[10px] text-warning font-medium">RUN no verificado / IPE</span>
                            )}
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. 23.456.789-K"
                            value={formData.estudiante_rut}
                            onChange={(e) =>
                              setFormData({ ...formData, estudiante_rut: e.target.value })
                            }
                            onBlur={() => {
                              if (formData.estudiante_rut.trim()) {
                                setFormData((prev) => ({
                                  ...prev,
                                  estudiante_rut: formatRut(prev.estudiante_rut),
                                }));
                              }
                            }}
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Fecha de Nacimiento *
                          </label>
                          <input
                            type="date"
                            value={formData.estudiante_fecha_nacimiento}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormData({
                                ...formData,
                                estudiante_fecha_nacimiento: val,
                              });
                              const edadCalc = calcularEdadDesdeFecha(val);
                              if (edadCalc) {
                                setFichaExtendida((prev) => ({
                                  ...prev,
                                  estudiante_edad: edadCalc,
                                }));
                              }
                            }}
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Sexo / Género
                          </label>
                          <select
                            value={formData.estudiante_genero}
                            onChange={(e) =>
                              setFormData({ ...formData, estudiante_genero: e.target.value })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="femenino">Femenino</option>
                            <option value="masculino">Masculino</option>
                            <option value="otro">Otro / Prefiero no declarar</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Nacionalidad
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. Chilena"
                            value={formData.estudiante_nacionalidad}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                estudiante_nacionalidad: e.target.value,
                              })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Dirección de Domicilio *
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. Av. Los Quillayes 1234, Block B, Depto 402"
                            value={formData.estudiante_direccion}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                estudiante_direccion: e.target.value,
                              })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Comuna *
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. La Florida, Santiago, Maipú..."
                            value={formData.estudiante_comuna}
                            onChange={(e) =>
                              setFormData({ ...formData, estudiante_comuna: e.target.value })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1.5">
                            Fono de Contacto (Estudiante / Hogar)
                          </label>
                          <input
                            type="tel"
                            placeholder="Ej. +56 9 8765 4321"
                            value={fichaExtendida.estudiante_telefono}
                            onChange={(e) =>
                              setFichaExtendida({
                                ...fichaExtendida,
                                estudiante_telefono: e.target.value,
                              })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end pt-4">
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              !formData.estudiante_nombres.trim() ||
                              !formData.estudiante_apellidos.trim()
                            ) {
                              toast.error("Por favor completa los nombres y apellidos.");
                              return;
                            }
                            setPaso(2);
                          }}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Antecedentes de Salud <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 2: ANTECEDENTES DE SALUD DEL ESTUDIANTE */}
                  {paso === 2 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                            <HeartPulse className="w-5 h-5 text-destructive" />
                            Paso 2: Antecedentes de Salud del Estudiante
                          </h2>
                          <p className="text-xs text-muted-foreground mt-1">
                            Información de salud, alergias, medicamentos, enfermedades crónicas, diagnóstico médico e impedimento de Educación Física.
                          </p>
                        </div>
                        <div className="w-full sm:w-56">
                          <select
                            aria-label="Previsión de Salud"
                            value={formData.prevision_salud}
                            onChange={(e) =>
                              setFormData({ ...formData, prevision_salud: e.target.value })
                            }
                            className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="FONASA">Previsión: FONASA</option>
                            <option value="ISAPRE">Previsión: ISAPRE</option>
                            <option value="DIPRECA / CAPREDENA">Previsión: DIPRECA / CAPREDENA</option>
                            <option value="Particular / Ninguna">Previsión: Particular / Ninguna</option>
                          </select>
                        </div>
                      </div>

                      <SeccionSaludDetallada
                        ficha={fichaExtendida}
                        onChange={setFichaExtendida}
                      />

                      <div className="flex justify-between pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(1)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaso(3)}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Antecedentes Académicos <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 3: ANTECEDENTES ACADÉMICOS DEL ESTUDIANTE */}
                  {paso === 3 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <BookOpen className="w-5 h-5 text-primary" />
                          Paso 3: Antecedentes Académicos del Estudiante
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Curso al que postula, establecimiento de procedencia, año de ingreso, repitencia, apoyo PIE y credencial de discapacidad.
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1.5">
                          Curso al que Postula *
                        </label>
                        <select
                          value={formData.curso_postula_id}
                          onChange={(e) =>
                            setFormData({ ...formData, curso_postula_id: e.target.value })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
                        >
                          <option value="">Selecciona el curso</option>
                          {opcionesCursoMatricula.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <SeccionAcademica
                        colegioProcedencia={formData.colegio_procedencia}
                        onChangeColegioProcedencia={(v) =>
                          setFormData((prev) => ({ ...prev, colegio_procedencia: v }))
                        }
                        repiteGrado={formData.repite_grado}
                        onChangeRepiteGrado={(v) =>
                          setFormData((prev) => ({ ...prev, repite_grado: v }))
                        }
                        esPie={formData.es_pie}
                        onChangeEsPie={(v) =>
                          setFormData((prev) => ({
                            ...prev,
                            es_pie: v,
                            diagnostico_pie: v ? prev.diagnostico_pie : "",
                          }))
                        }
                        diagnosticoPie={formData.diagnostico_pie}
                        onChangeDiagnosticoPie={(v) =>
                          setFormData((prev) => ({ ...prev, diagnostico_pie: v }))
                        }
                        ficha={fichaExtendida}
                        onChangeFicha={setFichaExtendida}
                      />

                      <div className="flex justify-between pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(2)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!formData.curso_postula_id) {
                              toast.error("Por favor selecciona el curso al que postula.");
                              return;
                            }
                            setPaso(4);
                          }}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Antecedentes Socioeconómicos <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 4: ANTECEDENTES SOCIOECONÓMICOS DEL ESTUDIANTE */}
                  {paso === 4 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <MapPin className="w-5 h-5 text-primary" />
                          Paso 4: Antecedentes Socioeconómicos del Estudiante
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Movilización rural, ascendencia y calidad indígena, situación judicial, retiro de jornada, grupo familiar y modalidad de almuerzo.
                        </p>
                      </div>

                      <SeccionSocioeconomica
                        ficha={fichaExtendida}
                        onChange={setFichaExtendida}
                        prioritario={formData.prioritario_preferente}
                        onChangePrioritario={(v) =>
                          setFormData((prev) => ({ ...prev, prioritario_preferente: v }))
                        }
                      />

                      <div className="flex justify-between pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(3)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaso(5)}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Personas Autorizadas para Retirar <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 5: PERSONAS AUTORIZADAS PARA RETIRAR AL ESTUDIANTE */}
                  {paso === 5 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <ClipboardCheck className="w-5 h-5 text-primary" />
                          Paso 5: Personas Autorizadas para Retirar al Estudiante
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Registra el nombre completo y número de teléfono de las personas autorizadas para retirar al estudiante del establecimiento.
                        </p>
                      </div>

                      <SeccionPersonasAutorizadas
                        ficha={fichaExtendida}
                        onChange={setFichaExtendida}
                      />

                      <div className="flex justify-between pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(4)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaso(6)}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Padres y Apoderados <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 6: PADRES, APODERADO TITULAR Y SUPLENTE */}
                  {paso === 6 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-primary" />
                          Paso 6: Antecedentes Padres, Apoderados / Tutor Legal
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Registra los datos de la madre, del padre y confirma quién actuará como apoderado titular ante el establecimiento.
                        </p>
                      </div>

                      {/* Datos de la Madre y del Padre (Planilla Excel) */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <BloqueProgenitor
                          titulo="Datos de la Madre"
                          datos={fichaExtendida.madre}
                          onChange={(madre) => setFichaExtendida({ ...fichaExtendida, madre })}
                          onCopiarATitular={() => copiarProgenitorATitular("Madre")}
                        />
                        <BloqueProgenitor
                          titulo="Datos del Padre"
                          datos={fichaExtendida.padre}
                          onChange={(padre) => setFichaExtendida({ ...fichaExtendida, padre })}
                          onCopiarATitular={() => copiarProgenitorATitular("Padre")}
                        />
                      </div>

                      {/* Apoderado Titular */}
                      <div className="space-y-4 pt-4 border-t border-border">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-primary">
                          Apoderado Titular / Tutor Legal (Obligatorio)
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Nombres *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Ej. Marcela Elena"
                              value={formData.apoderado_titular_nombres}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_nombres: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Apellidos *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Ej. Morales Vargas"
                              value={formData.apoderado_titular_apellidos}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_apellidos: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5 flex items-center justify-between">
                              <span>RUN Apoderado Titular *</span>
                              {formData.apoderado_titular_rut && validateRut(formData.apoderado_titular_rut) && (
                                <span className="text-[10px] text-success font-bold">RUT Válido ✓</span>
                              )}
                              {formData.apoderado_titular_rut && !validateRut(formData.apoderado_titular_rut) && formData.apoderado_titular_rut.length >= 7 && (
                                <span className="text-[10px] text-destructive font-bold">RUN Inválido</span>
                              )}
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Ej. 14.234.567-8"
                              value={formData.apoderado_titular_rut}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_rut: e.target.value,
                                })
                              }
                              onBlur={() => {
                                if (formData.apoderado_titular_rut.trim()) {
                                  setFormData((prev) => ({
                                    ...prev,
                                    apoderado_titular_rut: formatRut(prev.apoderado_titular_rut),
                                  }));
                                }
                              }}
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Parentesco con el Estudiante *
                            </label>
                            <select
                              value={formData.apoderado_titular_parentesco}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_parentesco: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            >
                              <option value="Madre">Madre</option>
                              <option value="Padre">Padre</option>
                              <option value="Abuela">Abuela</option>
                              <option value="Abuelo">Abuelo</option>
                              <option value="Tutor Legal">Tutor Legal</option>
                              <option value="Tío/a">Tío/a</option>
                              <option value="Hermano/a Mayor">Hermano/a Mayor</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Teléfono Móvil (WhatsApp) *
                            </label>
                            <input
                              type="tel"
                              required
                              placeholder="Ej. +56 9 8765 4321"
                              value={formData.apoderado_titular_telefono}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_telefono: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Correo Electrónico *
                            </label>
                            <input
                              type="email"
                              placeholder="Ej. apoderado@gmail.com"
                              value={formData.apoderado_titular_email}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_email: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Nivel de Estudios
                            </label>
                            <select
                              value={formData.apoderado_titular_nivel_estudios}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_nivel_estudios: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            >
                              <option value="Educación Básica">Educación Básica</option>
                              <option value="Educación Media Incompleta">
                                Educación Media Incompleta
                              </option>
                              <option value="Educación Media Completa">
                                Educación Media Completa
                              </option>
                              <option value="Técnico Profesional Superior">
                                Técnico Profesional Superior
                              </option>
                              <option value="Universitario">Universitario</option>
                              <option value="Postgrado">Postgrado</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Ocupación / Profesión
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. Enfermera, Emprendedor, Docente..."
                              value={formData.apoderado_titular_ocupacion}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_ocupacion: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Dirección del Apoderado Titular
                            </label>
                            <input
                              type="text"
                              placeholder="Dirección particular del apoderado titular"
                              value={formData.apoderado_titular_direccion}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_titular_direccion: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Apoderado Suplente */}
                      <div className="space-y-4 pt-4 border-t border-border">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Apoderado Suplente (Contacto de Emergencia - Opcional)
                          </h3>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Nombre Completo
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. Roberto Silva"
                              value={formData.apoderado_suplente_nombres}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_suplente_nombres: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              RUN
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. 13.987.654-3"
                              value={formData.apoderado_suplente_rut}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_suplente_rut: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Teléfono
                            </label>
                            <input
                              type="tel"
                              placeholder="Ej. +56 9 1122 3344"
                              value={formData.apoderado_suplente_telefono}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  apoderado_suplente_telefono: e.target.value,
                                })
                              }
                              className="w-full bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-between pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(5)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              !formData.apoderado_titular_nombres.trim() ||
                              !formData.apoderado_titular_rut.trim() ||
                              !formData.apoderado_titular_telefono.trim()
                            ) {
                              toast.error(
                                "Por favor completa el nombre, RUT y teléfono del apoderado titular."
                              );
                              return;
                            }
                            if (!fichaExtendida.nombre_apoderado_firma.trim()) {
                              setFichaExtendida((prev) => ({
                                ...prev,
                                nombre_apoderado_firma: `${formData.apoderado_titular_nombres} ${formData.apoderado_titular_apellidos}`.trim(),
                              }));
                            }
                            setPaso(7);
                          }}
                          className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg text-xs shadow-md transition-all hover:bg-primary/90 flex items-center gap-2"
                        >
                          Siguiente: Autorizaciones y Documentos <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 7: AUTORIZACIONES, DECLARACIÓN Y DOCUMENTOS */}
                  {paso === 7 && (
                    <div className="space-y-6 animate-in fade-in-50">
                      <div className="border-b border-border pb-4">
                        <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                          <FileCheck2 className="w-5 h-5 text-primary" />
                          Paso 7: Autorizaciones, Declaración y Documentos
                        </h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          Adjunta los certificados disponibles (PDF o imagen), revisa las autorizaciones institucionales y confirma tu adhesión al PEI, RICE y proceso SAE.
                        </p>
                      </div>

                      {estadoPortal?.documentosEnLinea === false ? (
                        <div className="p-4 bg-warning/5 border border-warning/30 rounded-xl text-xs text-foreground">
                          En este momento los documentos no se reciben en línea. Envía tu solicitud
                          y presenta los certificados directamente en Secretaría.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          {/* Doc 1: Nacimiento */}
                          <div className="p-4 bg-surface-2/40 border border-border rounded-xl space-y-3">
                            <div className="flex items-center gap-2 text-primary font-bold text-xs">
                              <FileText className="w-4 h-4" />
                              Cert. de Nacimiento
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Para Asignación Familiar o Matrícula (Registro Civil).
                            </p>
                            <label className="cursor-pointer block">
                              <input
                                type="file"
                                accept={ACCEPT_DOCUMENTOS}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0] || null;
                                  setFilesToUpload((prev) => ({ ...prev, nacimiento: f }));
                                }}
                              />
                              <div className="w-full py-2 px-3 bg-surface border border-border rounded-lg text-[11px] font-semibold text-center hover:bg-surface-2 transition-colors flex items-center justify-center gap-1.5 truncate">
                                <Upload className="w-3.5 h-3.5" />
                                {filesToUpload.nacimiento
                                  ? filesToUpload.nacimiento.name
                                  : "Seleccionar archivo"}
                              </div>
                            </label>
                          </div>

                          {/* Doc 2: Notas */}
                          <div className="p-4 bg-surface-2/40 border border-border rounded-xl space-y-3">
                            <div className="flex items-center gap-2 text-primary font-bold text-xs">
                              <FileText className="w-4 h-4" />
                              Cert. de Estudios / Notas
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Certificado anual de notas o informe del colegio anterior.
                            </p>
                            <label className="cursor-pointer block">
                              <input
                                type="file"
                                accept={ACCEPT_DOCUMENTOS}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0] || null;
                                  setFilesToUpload((prev) => ({ ...prev, notas: f }));
                                }}
                              />
                              <div className="w-full py-2 px-3 bg-surface border border-border rounded-lg text-[11px] font-semibold text-center hover:bg-surface-2 transition-colors flex items-center justify-center gap-1.5 truncate">
                                <Upload className="w-3.5 h-3.5" />
                                {filesToUpload.notas
                                  ? filesToUpload.notas.name
                                  : "Seleccionar archivo"}
                              </div>
                            </label>
                          </div>

                          {/* Doc 3: Salud / PIE */}
                          <div className="p-4 bg-surface-2/40 border border-border rounded-xl space-y-3">
                            <div className="flex items-center gap-2 text-primary font-bold text-xs">
                              <FileText className="w-4 h-4" />
                              Informe Médico / PIE
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              Diagnóstico especialista o informe psicopedagógico (si aplica).
                            </p>
                            <label className="cursor-pointer block">
                              <input
                                type="file"
                                accept={ACCEPT_DOCUMENTOS}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0] || null;
                                  setFilesToUpload((prev) => ({ ...prev, salud: f }));
                                }}
                              />
                              <div className="w-full py-2 px-3 bg-surface border border-border rounded-lg text-[11px] font-semibold text-center hover:bg-surface-2 transition-colors flex items-center justify-center gap-1.5 truncate">
                                <Upload className="w-3.5 h-3.5" />
                                {filesToUpload.salud
                                  ? filesToUpload.salud.name
                                  : "Seleccionar archivo"}
                              </div>
                            </label>
                          </div>
                        </div>
                      )}

                      {/* Observaciones adicionales */}
                      <div>
                        <label className="block text-xs font-semibold text-foreground mb-1.5">
                          Observaciones o Mensaje al Establecimiento (Opcional)
                        </label>
                        <textarea
                          rows={3}
                          placeholder="Indica cualquier antecedente adicional que sea relevante para el proceso de matrícula..."
                          value={formData.observaciones_apoderado}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              observaciones_apoderado: e.target.value,
                            })
                          }
                          className="w-full bg-surface-2 border border-border rounded-xl p-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>

                      {/* Autorizaciones y Declaración PEI / RICE / SAE (Planilla Excel) */}
                      <div className="pt-2 border-t border-border">
                        <SeccionAutorizaciones
                          ficha={fichaExtendida}
                          onChange={setFichaExtendida}
                          nombreColegio={colegio.nombre}
                          contextoDeclaracion={{
                            anio: periodoActivo?.anio || 2026,
                            comuna: formData.estudiante_comuna,
                            cursoNombre: resolverCursoSeleccionado(
                              formData.curso_postula_id,
                              opcionesCursoMatricula
                            ).label,
                            estudianteNombre: `${formData.estudiante_nombres} ${formData.estudiante_apellidos}`.trim(),
                            estudianteRut: formData.estudiante_rut,
                            apoderadoNombre: `${formData.apoderado_titular_nombres} ${formData.apoderado_titular_apellidos}`.trim(),
                            apoderadoRut: formData.apoderado_titular_rut,
                          }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4">
                        <button
                          type="button"
                          onClick={() => setPaso(6)}
                          className="px-5 py-2.5 bg-surface-2 hover:bg-surface-3 text-foreground font-semibold rounded-lg text-xs flex items-center gap-2"
                        >
                          <ArrowLeft className="w-4 h-4" /> Volver
                        </button>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              const { label: cursoLabel } = resolverCursoSeleccionado(
                                formData.curso_postula_id,
                                opcionesCursoMatricula
                              );
                              const ok = exportarFichaMatriculaPDF({
                                colegioNombre: colegio.nombre,
                                anio: periodoActivo?.anio || 2026,
                                cursoNombre: cursoLabel || undefined,
                                estudiante: {
                                  nombres: formData.estudiante_nombres,
                                  apellidos: formData.estudiante_apellidos,
                                  rut: formData.estudiante_rut,
                                  fecha_nacimiento: formData.estudiante_fecha_nacimiento,
                                  genero: formData.estudiante_genero,
                                  nacionalidad: formData.estudiante_nacionalidad,
                                  direccion: formData.estudiante_direccion,
                                  comuna: formData.estudiante_comuna,
                                },
                                academico: {
                                  colegio_procedencia: formData.colegio_procedencia,
                                  repite_grado: formData.repite_grado,
                                  es_pie: formData.es_pie,
                                  diagnostico_pie: formData.diagnostico_pie,
                                  prioritario_preferente: formData.prioritario_preferente,
                                },
                                salud: {
                                  prevision_salud: formData.prevision_salud,
                                },
                                apoderadoTitular: {
                                  nombres: formData.apoderado_titular_nombres,
                                  apellidos: formData.apoderado_titular_apellidos,
                                  rut: formData.apoderado_titular_rut,
                                  parentesco: formData.apoderado_titular_parentesco,
                                  telefono: formData.apoderado_titular_telefono,
                                  email: formData.apoderado_titular_email,
                                  direccion: formData.apoderado_titular_direccion,
                                  nivel_estudios: formData.apoderado_titular_nivel_estudios,
                                  ocupacion: formData.apoderado_titular_ocupacion,
                                },
                                apoderadoSuplente: {
                                  nombres: formData.apoderado_suplente_nombres,
                                  rut: formData.apoderado_suplente_rut,
                                  telefono: formData.apoderado_suplente_telefono,
                                },
                                observaciones: formData.observaciones_apoderado,
                                ficha: fichaExtendida,
                              });
                              if (!ok) {
                                toast.error(
                                  "Habilita las ventanas emergentes en tu navegador para exportar a PDF"
                                );
                              } else {
                                toast.success("Ficha de matrícula generada en PDF");
                              }
                            }}
                            className="px-4 py-2.5 bg-surface border border-border hover:bg-surface-2 text-foreground font-semibold rounded-xl text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <FileText className="w-4 h-4 text-destructive" />
                            Exportar PDF
                          </button>
                          <button
                            type="button"
                            disabled={mutationSubmit.isPending}
                            onClick={() => mutationSubmit.mutate()}
                            className="px-8 py-3 bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-xl text-xs shadow-lg shadow-primary/20 transition-all flex items-center gap-2 disabled:opacity-50"
                          >
                            {mutationSubmit.isPending ? (
                              "Procesando matrícula…"
                            ) : (
                              <>
                                <CheckCircle2 className="w-4 h-4" /> Enviar Solicitud de Matrícula
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* SECCIÓN 2: CONSULTA Y SEGUIMIENTO EN VIVO                                 */}
        {/* ========================================================================= */}
        {activeTab === "seguimiento" && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="bg-surface border border-border rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
              <div className="text-center space-y-1.5">
                <h2 className="text-xl font-bold tracking-tight text-foreground">
                  Consultar Estado de Matrícula
                </h2>
                <p className="text-xs text-muted-foreground">
                  Ingresa el código de seguimiento que recibiste al postular y el RUN del
                  estudiante. Si la postulación se hizo sin RUN del estudiante, consulta
                  directamente en el establecimiento.
                </p>
              </div>

              <form
                onSubmit={handleSearchTracking}
                className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2"
              >
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Código de seguimiento"
                    aria-label="Código de seguimiento"
                    maxLength={40}
                    autoComplete="off"
                    value={trackingCodeInput}
                    onChange={(e) => setTrackingCodeInput(e.target.value)}
                    className="w-full bg-surface-2 border border-border rounded-xl pl-10 pr-4 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
                  />
                </div>
                <input
                  type="text"
                  placeholder="RUN del estudiante (12.345.678-9)"
                  aria-label="RUN del estudiante"
                  maxLength={20}
                  autoComplete="off"
                  value={trackingRutInput}
                  onChange={(e) => setTrackingRutInput(e.target.value)}
                  className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
                />
                <button
                  type="submit"
                  disabled={loadingTracking}
                  className="px-5 py-2.5 bg-primary text-primary-foreground font-semibold rounded-xl text-xs shadow-md transition-all hover:bg-primary/90 flex items-center justify-center gap-1.5"
                >
                  {loadingTracking ? "Buscando…" : "Consultar"}
                </button>
              </form>
            </div>

            {/* Resultado de la Búsqueda */}
            {consulta && (
              <div>
                {loadingTracking ? (
                  <div className="text-center py-12 text-xs text-muted-foreground">
                    Consultando registros oficiales…
                  </div>
                ) : trackingError ? (
                  <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                    <AlertTriangle className="w-10 h-10 text-warning mx-auto mb-2" />
                    <h3 className="text-base font-bold text-foreground">
                      El servicio de consulta no está disponible
                    </h3>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Intenta nuevamente en unos minutos o consulta directamente en el
                      establecimiento.
                    </p>
                  </div>
                ) : trackingRespuesta?.resultado === "limitado" ? (
                  <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                    <Clock className="w-10 h-10 text-warning mx-auto mb-2" />
                    <h3 className="text-base font-bold text-foreground">Demasiados intentos</h3>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Por seguridad, la consulta está pausada temporalmente. Intenta más tarde.
                    </p>
                  </div>
                ) : !trackingResult ? (
                  <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                    <AlertTriangle className="w-10 h-10 text-warning mx-auto mb-2" />
                    <h3 className="text-base font-bold text-foreground">
                      No encontramos una postulación con esos datos
                    </h3>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Verifica el código y el RUN del estudiante, o consulta directamente en el
                      establecimiento.
                    </p>
                  </div>
                ) : (
                  (() => {
                    const info =
                      ESTADO_INFO[trackingResult.estado as MatriculaEstado] ||
                      ESTADO_INFO.solicitada;
                    const InfoIcon = info.icon;
                    const fecha = (v: string | null) =>
                      v ? new Date(v).toLocaleDateString("es-CL") : "—";

                    return (
                      <div className="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm animate-in fade-in-50">
                        {/* Estado Header */}
                        <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
                          <div className="space-y-1">
                            <span className="text-[11px] font-mono text-muted-foreground uppercase">
                              Código: {trackingResult.codigo_seguimiento}
                            </span>
                            <h3 className="text-lg font-bold text-foreground">
                              {trackingResult.estudiante_nombre}
                            </h3>
                          </div>

                          <div
                            className={`px-3.5 py-1.5 rounded-full border flex items-center gap-2 text-xs font-bold ${info.bg} ${info.text} ${info.border}`}
                          >
                            <InfoIcon className="w-4 h-4" />
                            {info.label}
                          </div>
                        </div>

                        {/* Descripción del Estado */}
                        <div className="p-4 bg-surface-2/40 border border-border rounded-xl text-xs space-y-1">
                          <span className="font-semibold text-foreground block">
                            Detalle del Estado:
                          </span>
                          <p className="text-muted-foreground leading-relaxed">{info.desc}</p>
                        </div>

                        {/* Motivo público de la observación (nunca las notas internas) */}
                        {trackingResult.estado === "observada" &&
                          trackingResult.motivo_observacion && (
                            <div className="p-4 bg-warning/10 border border-warning/30 rounded-xl text-xs space-y-1">
                              <span className="font-bold text-warning block flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4" /> Observaciones del Colegio:
                              </span>
                              <p className="text-foreground">{trackingResult.motivo_observacion}</p>
                            </div>
                          )}

                        {/* Si está aprobada: N° Matrícula y Curso Asignado */}
                        {trackingResult.estado === "aprobada" && (
                          <div className="grid grid-cols-2 gap-4 p-4 bg-success/10 border border-success/30 rounded-xl text-xs">
                            <div>
                              <span className="text-success block font-semibold text-[11px]">
                                N° Matrícula Oficial
                              </span>
                              <span className="text-xl font-bold font-mono text-success">
                                #{trackingResult.numero_matricula || "Asignado"}
                              </span>
                            </div>
                            <div>
                              <span className="text-success block font-semibold text-[11px]">
                                Curso Asignado
                              </span>
                              <span className="text-sm font-bold text-foreground">
                                {trackingResult.curso_asignado ||
                                  trackingResult.curso_postula ||
                                  "—"}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Resumen de Información */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-2">
                          <div>
                            <span className="text-muted-foreground block text-[10px]">
                              Curso al que Postula
                            </span>
                            <span className="font-medium text-foreground">
                              {trackingResult.curso_postula || "—"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block text-[10px]">
                              Fecha de Postulación
                            </span>
                            <span className="font-medium text-foreground">
                              {fecha(trackingResult.fecha_postulacion)}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block text-[10px]">
                              Última Actualización
                            </span>
                            <span className="font-medium text-foreground">
                              {fecha(trackingResult.actualizado_en)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground bg-surface/50 mt-12">
        <p>
          {colegio.nombre} — Sistema de Matrícula Digital impulsado por{" "}
          <strong className="text-foreground">HorarioES</strong>.
        </p>
      </footer>
    </div>
  );
}
