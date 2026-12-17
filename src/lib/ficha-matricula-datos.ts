// Modelo extendido de la Ficha Oficial de Matrícula (Planilla Excel Admisión 2026).
// Compatible con columna dedicada `matriculas.datos_ficha` (JSONB) y con respaldo transparente
// en `observaciones_apoderado` para entornos donde aún no se aplica la migración SQL.
import { z } from "zod";

export const CURSOS_MATRICULA_ESTANDAR = [
  "Pre-Kínder",
  "Kínder",
  "1°",
  "2°",
  "3°",
  "4°",
  "5°",
  "6°",
  "7°",
  "8°",
] as const;
export type CursoMatriculaEstandar = (typeof CURSOS_MATRICULA_ESTANDAR)[number];

export interface CursoDbBasico {
  id: string;
  nombre: string;
  nivel?: string | null;
}

export interface OpcionCursoMatricula {
  value: string;
  label: CursoMatriculaEstandar;
  cursoId: string | null;
}

function normalizarTextoCurso(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function coincideCursoConEstandar(curso: CursoDbBasico, label: CursoMatriculaEstandar): boolean {
  const norm = normalizarTextoCurso(curso.nombre);
  if (norm.includes("opcion 4") || norm.includes("taller") || norm.includes("medio")) {
    return false;
  }
  if (label === "Pre-Kínder") {
    return /\bpre[\s-]*kinder\b|\bpk\b|\bnt1\b/.test(norm);
  }
  if (label === "Kínder") {
    return !/\bpre[\s-]*kinder\b/.test(norm) && /\bkinder\b|\bnt2\b/.test(norm);
  }
  const num = label.replace(/\D/g, "");
  const regex = new RegExp(`^0?${num}(?:\\s*[°ºo]|ro|do|to|vo)?(?:\\s|$|\\b)`);
  return regex.test(norm);
}

/**
 * Genera exactamente las opciones estándar solicitadas para el formulario de matrícula
 * (Pre-Kínder, Kínder, 1° a 8°), vinculando automáticamente el UUID real de `public.cursos`
 * cuando existe coincidencia en el establecimiento.
 */
export function construirOpcionesCursoMatricula(
  cursosDb: readonly CursoDbBasico[]
): OpcionCursoMatricula[] {
  const usados = new Set<string>();
  return CURSOS_MATRICULA_ESTANDAR.map((label) => {
    const match = cursosDb.find((c) => !usados.has(c.id) && coincideCursoConEstandar(c, label));
    if (match) {
      usados.add(match.id);
      return { value: match.id, label, cursoId: match.id };
    }
    return { value: `estandar:${label}`, label, cursoId: null };
  });
}

export function resolverCursoSeleccionado(
  valor: string,
  opciones: readonly OpcionCursoMatricula[]
): { cursoId: string | null; label: string } {
  if (!valor) return { cursoId: null, label: "" };
  const encontrada = opciones.find((op) => op.value === valor);
  if (encontrada) {
    return { cursoId: encontrada.cursoId, label: encontrada.label };
  }
  if (valor.startsWith("estandar:")) {
    return { cursoId: null, label: valor.slice("estandar:".length) };
  }
  return { cursoId: valor, label: "" };
}

export const OPCIONES_VIVE_CON = [
  "PADRE",
  "MADRE",
  "ABUELO/A",
  "TÍOS / TÍAS",
  "OTRO",
] as const;
export type OpcionViveCon = (typeof OPCIONES_VIVE_CON)[number];

export const ESTADOS_TRAMITE = ["si", "no", "en_tramite"] as const;
export type EstadoTramite = (typeof ESTADOS_TRAMITE)[number];

export const OPCIONES_RETIRO_JORNADA = [
  "Retira apoderado/a o persona autorizada",
  "Movilización rural / transporte escolar",
  "Furgón escolar particular",
  "Se retira solo/a con autorización",
  "Otro",
] as const;

export const OPCIONES_MODALIDAD_ALMUERZO = [
  "Almuerzo JUNAEB (casino del establecimiento)",
  "Trae colación / almuerzo desde casa",
  "Almuerza en su domicilio",
  "Otro",
] as const;

export const OPCIONES_NIVEL_EDUCACIONAL = [
  "Sin escolaridad",
  "Educación Básica Incompleta",
  "Educación Básica Completa",
  "Educación Media Incompleta",
  "Educación Media Completa",
  "Técnico Nivel Medio",
  "Técnico Profesional Superior",
  "Universitario Incompleto",
  "Universitario Completo",
  "Postgrado",
] as const;

const texto = (max: number) => z.string().trim().max(max);
const opcionalEmail = z.union([z.literal(""), z.string().trim().email().max(150)]);

export const PersonaAutorizadaRetiroSchema = z.object({
  nombre: texto(120),
  telefono: texto(40),
});
export type PersonaAutorizadaRetiro = z.infer<typeof PersonaAutorizadaRetiroSchema>;

export const DatosProgenitorSchema = z.object({
  nombre_completo: texto(150),
  rut: texto(20),
  fecha_nacimiento: texto(20),
  profesion_oficio: texto(120),
  nivel_educacional: texto(80),
  direccion: texto(200),
  telefono: texto(40),
  correo: opcionalEmail,
});
export type DatosProgenitor = z.infer<typeof DatosProgenitorSchema>;

/** Respuesta a «¿Optará a clases de religión?»; "" = no respondida. */
export const OPCIONES_RELIGION = ["si", "no", ""] as const;
export type OpcionReligion = (typeof OPCIONES_RELIGION)[number];

/** Texto para mostrar la opción de religión. */
export function textoReligion(v: OpcionReligion | undefined | null): string {
  return v === "si" ? "Sí" : v === "no" ? "No" : "Sin respuesta";
}

export const FichaMatriculaExtendidaSchema = z.object({
  // 1. Antecedentes estudiante (adicionales a columnas base)
  estudiante_telefono: texto(40).default(""),
  estudiante_edad: texto(20).default(""),

  // 2. Antecedentes de salud del estudiante
  tiene_alergias: z.boolean().default(false),
  detalle_alergias: texto(300).default(""),
  toma_medicamento: z.boolean().default(false),
  detalle_medicamento: texto(300).default(""),
  tiene_enfermedad_cronica: z.boolean().default(false),
  detalle_enfermedad_cronica: texto(300).default(""),
  tiene_diagnostico_medico: z.boolean().default(false),
  detalle_diagnostico_medico: texto(300).default(""),
  impedimento_ed_fisica: z.boolean().default(false),
  motivo_impedimento_ed_fisica: texto(300).default(""),

  // 3. Antecedentes académicos del estudiante
  curso_postula_nombre: texto(80).default(""),
  anio_ingreso: texto(10).default(""),
  es_estudiante_nuevo: z.boolean().default(false),
  curso_repetido: texto(80).default(""),
  curso_procedencia_id: texto(64).default(""),
  curso_procedencia_nombre: texto(80).default(""),
  anio_procedencia: texto(10).default(""),
  situacion_academica_origen: z
    .enum(["", "promovido", "repite", "retirado", "trasladado", "pendiente"])
    .default(""),
  entrega_carpeta_pie: z.boolean().default(false),
  credencial_discapacidad: z.enum(ESTADOS_TRAMITE).default("no"),

  // 4. Antecedentes socioeconómicos del estudiante
  requiere_movilizacion_rural: z.boolean().default(false),
  sector_movilizacion_rural: texto(150).default(""),
  ascendencia_indigena: z.boolean().default(false),
  pueblo_indigena: texto(100).default(""),
  certificado_calidad_indigena: z.enum(ESTADOS_TRAMITE).default("no"),
  proceso_judicial_vigente: z.boolean().default(false),
  detalle_proceso_judicial: texto(300).default(""),
  modalidad_retiro_jornada: texto(150).default(""),
  vive_con_opciones: z.array(z.enum(OPCIONES_VIVE_CON)).default([]),
  vive_con_otro: texto(100).default(""),
  modalidad_almuerzo: texto(150).default(""),

  // 5. Personas autorizadas para retirar al estudiante (planilla Excel: 3 filas base)
  personas_autorizadas_retiro: z
    .array(PersonaAutorizadaRetiroSchema)
    .max(6)
    .default([
      { nombre: "", telefono: "" },
      { nombre: "", telefono: "" },
      { nombre: "", telefono: "" },
    ]),

  // 6. Antecedentes Padres / Apoderados / Tutor Legal
  madre: DatosProgenitorSchema.default({
    nombre_completo: "",
    rut: "",
    fecha_nacimiento: "",
    profesion_oficio: "",
    nivel_educacional: "",
    direccion: "",
    telefono: "",
    correo: "",
  }),
  padre: DatosProgenitorSchema.default({
    nombre_completo: "",
    rut: "",
    fecha_nacimiento: "",
    profesion_oficio: "",
    nivel_educacional: "",
    direccion: "",
    telefono: "",
    correo: "",
  }),

  // 7. Autorizaciones y Declaración
  autoriza_fotos_videos: z.boolean().default(false),
  autoriza_salidas_pedagogicas: z.boolean().default(false),
  autoriza_vacunacion_cesfam: z.boolean().default(false),
  autoriza_evaluacion_especialista: z.boolean().default(false),
  declara_adhesion_pei_rice_sae: z.boolean().default(false),
  nombre_apoderado_firma: texto(160).default(""),

  // 8. Clases de religión: "si" | "no"; "" = sin respuesta (fichas anteriores a esta pregunta).
  opta_religion: z.enum(OPCIONES_RELIGION).default(""),
  religion_credo: texto(80).default(""),
  religion_declaracion_aceptada: z.boolean().default(false),
});

export type FichaMatriculaExtendida = z.infer<typeof FichaMatriculaExtendidaSchema>;

export function crearProgenitorVacio(): DatosProgenitor {
  return {
    nombre_completo: "",
    rut: "",
    fecha_nacimiento: "",
    profesion_oficio: "",
    nivel_educacional: "",
    direccion: "",
    telefono: "",
    correo: "",
  };
}

export function crearFichaExtendidaVacia(anioActual = new Date().getFullYear()): FichaMatriculaExtendida {
  return {
    estudiante_telefono: "",
    estudiante_edad: "",
    tiene_alergias: false,
    detalle_alergias: "",
    toma_medicamento: false,
    detalle_medicamento: "",
    tiene_enfermedad_cronica: false,
    detalle_enfermedad_cronica: "",
    tiene_diagnostico_medico: false,
    detalle_diagnostico_medico: "",
    impedimento_ed_fisica: false,
    motivo_impedimento_ed_fisica: "",
    curso_postula_nombre: "",
    anio_ingreso: String(anioActual),
    es_estudiante_nuevo: false,
    curso_repetido: "",
    curso_procedencia_id: "",
    curso_procedencia_nombre: "",
    anio_procedencia: "",
    situacion_academica_origen: "",
    entrega_carpeta_pie: false,
    credencial_discapacidad: "no",
    requiere_movilizacion_rural: false,
    sector_movilizacion_rural: "",
    ascendencia_indigena: false,
    pueblo_indigena: "",
    certificado_calidad_indigena: "no",
    proceso_judicial_vigente: false,
    detalle_proceso_judicial: "",
    modalidad_retiro_jornada: "",
    vive_con_opciones: [],
    vive_con_otro: "",
    modalidad_almuerzo: "",
    personas_autorizadas_retiro: [
      { nombre: "", telefono: "" },
      { nombre: "", telefono: "" },
      { nombre: "", telefono: "" },
    ],
    madre: crearProgenitorVacio(),
    padre: crearProgenitorVacio(),
    autoriza_fotos_videos: false,
    autoriza_salidas_pedagogicas: false,
    autoriza_vacunacion_cesfam: false,
    autoriza_evaluacion_especialista: false,
    declara_adhesion_pei_rice_sae: false,
    nombre_apoderado_firma: "",
    opta_religion: "",
    religion_credo: "",
    religion_declaracion_aceptada: false,
  };
}

/** Calcula edad en años cumplidos desde una fecha ISO YYYY-MM-DD. */
export function calcularEdadDesdeFecha(fechaIso: string | null | undefined): string {
  if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso)) return "";
  const [y, m, d] = fechaIso.split("-").map(Number);
  const hoy = new Date();
  let edad = hoy.getFullYear() - y;
  const diffMes = hoy.getMonth() + 1 - m;
  if (diffMes < 0 || (diffMes === 0 && hoy.getDate() < d)) {
    edad -= 1;
  }
  if (edad < 0 || edad > 120) return "";
  return `${edad} años`;
}

/** Construye el resumen textual de `estudiante_vive_con` a partir de las casillas del Excel. */
export function resumirViveCon(opciones: readonly OpcionViveCon[], otro: string): string {
  if (!opciones.length) return otro.trim() || "Ambos padres";
  return opciones
    .map((op) => (op === "OTRO" && otro.trim() ? `Otro (${otro.trim()})` : op))
    .join(", ");
}

/** Construye un resumen legible para la columna clásica `alergias_enfermedades`. */
export function resumirSaludLegado(ficha: FichaMatriculaExtendida): string {
  const partes: string[] = [];
  if (ficha.tiene_alergias) {
    partes.push(`Alergias: ${ficha.detalle_alergias.trim() || "Sí"}`);
  }
  if (ficha.tiene_enfermedad_cronica) {
    partes.push(`Enfermedad crónica: ${ficha.detalle_enfermedad_cronica.trim() || "Sí"}`);
  }
  if (ficha.tiene_diagnostico_medico) {
    partes.push(`Diagnóstico médico: ${ficha.detalle_diagnostico_medico.trim() || "Sí"}`);
  }
  if (ficha.impedimento_ed_fisica) {
    partes.push(
      `Impedimento Ed. Física: ${ficha.motivo_impedimento_ed_fisica.trim() || "Sí"}`
    );
  }
  return partes.join(" | ");
}

export function etiquetaEstadoTramite(v: EstadoTramite | undefined | null): string {
  if (v === "si") return "Sí";
  if (v === "en_tramite") return "En trámite";
  return "No";
}

// Marcador estructurado para respaldo en `observaciones_apoderado` si `datos_ficha` aún no existe en BD.
const MARCADOR_INICIO = "\n---FICHA_MATRICULA_V2---\n";
const MARCADOR_FIN = "\n---FIN_FICHA_MATRICULA_V2---";

/** Elimina propiedades vacías para mantener compacto el payload de respaldo. */
export function limpiarFichaParaGuardar(ficha: FichaMatriculaExtendida): FichaMatriculaExtendida {
  const autorizadas = ficha.personas_autorizadas_retiro.filter(
    (p) => p.nombre.trim() !== "" || p.telefono.trim() !== ""
  );
  return {
    ...ficha,
    detalle_alergias: ficha.tiene_alergias ? ficha.detalle_alergias.trim() : "",
    detalle_medicamento: ficha.toma_medicamento ? ficha.detalle_medicamento.trim() : "",
    detalle_enfermedad_cronica: ficha.tiene_enfermedad_cronica
      ? ficha.detalle_enfermedad_cronica.trim()
      : "",
    detalle_diagnostico_medico: ficha.tiene_diagnostico_medico
      ? ficha.detalle_diagnostico_medico.trim()
      : "",
    motivo_impedimento_ed_fisica: ficha.impedimento_ed_fisica
      ? ficha.motivo_impedimento_ed_fisica.trim()
      : "",
    sector_movilizacion_rural: ficha.requiere_movilizacion_rural
      ? ficha.sector_movilizacion_rural.trim()
      : "",
    pueblo_indigena: ficha.ascendencia_indigena ? ficha.pueblo_indigena.trim() : "",
    detalle_proceso_judicial: ficha.proceso_judicial_vigente
      ? ficha.detalle_proceso_judicial.trim()
      : "",
    vive_con_otro: ficha.vive_con_opciones.includes("OTRO") ? ficha.vive_con_otro.trim() : "",
    personas_autorizadas_retiro: autorizadas,
    religion_credo: ficha.opta_religion === "si" ? ficha.religion_credo.trim() : "",
    religion_declaracion_aceptada:
      ficha.opta_religion === "si" ? Boolean(ficha.religion_declaracion_aceptada) : false,
  };
}

/**
 * Embebe la ficha estructurada al final de `observaciones_apoderado` (respaldo seguro si la BD
 * todavía no tiene la columna JSONB `datos_ficha`).
 */
export function empaquetarObservacionesConFicha(
  observacionLibre: string,
  ficha: FichaMatriculaExtendida
): string {
  const limpia = observacionLibre.trim();
  const compacta = limpiarFichaParaGuardar(ficha);
  const json = JSON.stringify(compacta);
  return `${limpia}${MARCADOR_INICIO}${json}${MARCADOR_FIN}`;
}

/** Separa el comentario libre del apoderado del bloque de ficha extendida (si existe). */
export function separarObservacionesYFicha(observacionesRaw: string | null | undefined): {
  comentarioLibre: string;
  fichaEmbebida: FichaMatriculaExtendida | null;
} {
  const raw = observacionesRaw ?? "";
  const idxInicio = raw.indexOf(MARCADOR_INICIO);
  if (idxInicio === -1) {
    return { comentarioLibre: raw.trim(), fichaEmbebida: null };
  }
  const comentarioLibre = raw.slice(0, idxInicio).trim();
  const resto = raw.slice(idxInicio + MARCADOR_INICIO.length);
  const idxFin = resto.indexOf(MARCADOR_FIN);
  const jsonStr = (idxFin === -1 ? resto : resto.slice(0, idxFin)).trim();
  try {
    const parsed = JSON.parse(jsonStr);
    const res = FichaMatriculaExtendidaSchema.safeParse(parsed);
    if (res.success) {
      return { comentarioLibre, fichaEmbebida: res.data };
    }
  } catch {
    // Si el JSON está incompleto, devolvemos solo el comentario libre.
  }
  return { comentarioLibre, fichaEmbebida: null };
}

/**
 * Extrae la ficha extendida desde `matricula.datos_ficha` (si existe y tiene datos) o desde el
 * respaldo embebido en `observaciones_apoderado`, completando valores heredados cuando falten.
 */
export function extraerFichaExtendida(matricula: {
  datos_ficha?: Record<string, unknown> | FichaMatriculaExtendida | null;
  observaciones_apoderado?: string | null;
  estudiante_fecha_nacimiento?: string | null;
  estudiante_vive_con?: string | null;
  alergias_enfermedades?: string | null;
  medicamentos?: string | null;
  apoderado_titular_nombres?: string | null;
  apoderado_titular_apellidos?: string | null;
}): {
  ficha: FichaMatriculaExtendida;
  comentarioApoderado: string;
  tieneDatosExtendidos: boolean;
} {
  const { comentarioLibre, fichaEmbebida } = separarObservacionesYFicha(
    matricula.observaciones_apoderado
  );

  let origen: FichaMatriculaExtendida | null = null;
  if (matricula.datos_ficha && Object.keys(matricula.datos_ficha).length > 0) {
    const parsed = FichaMatriculaExtendidaSchema.safeParse(matricula.datos_ficha);
    if (parsed.success) origen = parsed.data;
  }
  if (!origen && fichaEmbebida) {
    origen = fichaEmbebida;
  }

  const base = crearFichaExtendidaVacia();
  const ficha: FichaMatriculaExtendida = origen
    ? {
        ...base,
        ...origen,
        madre: { ...base.madre, ...origen.madre },
        padre: { ...base.padre, ...origen.padre },
      }
    : {
        ...base,
        anio_ingreso: "",
        estudiante_edad: calcularEdadDesdeFecha(matricula.estudiante_fecha_nacimiento),
        tiene_alergias: Boolean(matricula.alergias_enfermedades?.trim()),
        detalle_alergias: matricula.alergias_enfermedades?.trim() ?? "",
        toma_medicamento: Boolean(matricula.medicamentos?.trim()),
        detalle_medicamento: matricula.medicamentos?.trim() ?? "",
        nombre_apoderado_firma: [
          matricula.apoderado_titular_nombres,
          matricula.apoderado_titular_apellidos,
        ]
          .filter(Boolean)
          .join(" "),
      };

  if (!ficha.estudiante_edad && matricula.estudiante_fecha_nacimiento) {
    ficha.estudiante_edad = calcularEdadDesdeFecha(matricula.estudiante_fecha_nacimiento);
  }
  if (!ficha.nombre_apoderado_firma) {
    ficha.nombre_apoderado_firma = [
      matricula.apoderado_titular_nombres,
      matricula.apoderado_titular_apellidos,
    ]
      .filter(Boolean)
      .join(" ");
  }

  return {
    ficha,
    comentarioApoderado: comentarioLibre,
    tieneDatosExtendidos: Boolean(origen),
  };
}
