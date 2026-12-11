// Ficha de matrícula imprimible, fiel a la planilla del establecimiento (Cuarto.xlsx,
// «FICHA MATRICULA ADMISIÓN 2026»). La geometría (columnas, filas, bordes, rellenos y rótulos) está
// en src/lib/matricula-plantilla-cuarto.ts, generada desde la hoja en blanco de esa planilla.
//
// Fuente única de datos: las columnas propias de `matriculas` y los antecedentes de la Ficha
// Admisión 2026 guardados en `matriculas.datos_ficha` (modelo en src/lib/ficha-matricula-datos.ts,
// el mismo que usan el formulario presencial, el portal público y la edición de la ficha).
// Aquí solo se traduce ese modelo a las celdas y casillas de la planilla.
import type { Matricula } from "@/lib/matricula.types";
import { CELDAS_AUTORIZADOS, FILAS_AUTORIZADOS, type CeldaCasilla, type CeldaDato } from "@/lib/matricula-plantilla-ficha";
import { formatRut } from "@/lib/rut";
import { extraerFichaExtendida, type OpcionViveCon } from "@/lib/ficha-matricula-datos";

// ---------------------------------------------------------------------------------------------
// Vista de los antecedentes para la planilla
// ---------------------------------------------------------------------------------------------
/** "si" | "no" | "" (vacío = sin dato: la ficha no tiene antecedentes extendidos). */
export type SiNo = "si" | "no" | "";
export type Credencial = "si" | "no" | "en_tramite" | "";

export interface PersonaFamiliar {
  nombre_completo: string;
  rut: string;
  fecha_nacimiento: string;
  profesion: string;
  nivel_educacional: string;
  direccion: string;
  telefono: string;
  correo: string;
}

export interface AutorizadoRetiro {
  nombre: string;
  telefono: string;
}

/** Antecedentes de la planilla que no tienen columna propia en `matriculas`. */
export interface AntecedentesPlanilla {
  estudiante: {
    fono_contacto: string;
    anio_ingreso: string;
    estudiante_nuevo: SiNo;
    curso_repetido: string;
  };
  salud: {
    alergias: string;
    medicamento: string;
    enfermedad_cronica: string;
    diagnostico_medico: string;
    impedimento_ed_fisica: SiNo;
    impedimento_motivo: string;
  };
  pie: { entrega_carpeta: SiNo; credencial_discapacidad: Credencial };
  socioeconomico: {
    movilizacion_rural: SiNo;
    sector: string;
    ascendencia_indigena: SiNo;
    pueblo: string;
    certificado_indigena: Credencial;
    proceso_judicial: SiNo;
    detalle_judicial: string;
    retiro: string;
    almuerzo: string;
    vive: Record<OpcionViveCon, boolean>;
    vive_otro: string;
  };
  madre: PersonaFamiliar;
  padre: PersonaFamiliar;
  autorizados_retiro: AutorizadoRetiro[];
  autorizaciones: {
    fotos_videos: SiNo;
    salidas_pedagogicas: SiNo;
    vacunacion: SiNo;
    evaluacion_especialista: SiNo;
    adhesion_pei: SiNo;
  };
}

/** Personas autorizadas a retirar que caben en la ficha (las seis que admite HorarioES). */
export const MAX_AUTORIZADOS = FILAS_AUTORIZADOS;

const personaVacia = (): PersonaFamiliar => ({
  nombre_completo: "",
  rut: "",
  fecha_nacimiento: "",
  profesion: "",
  nivel_educacional: "",
  direccion: "",
  telefono: "",
  correo: "",
});

const VIVE_VACIO: Record<OpcionViveCon, boolean> = {
  PADRE: false,
  MADRE: false,
  "ABUELO/A": false,
  "TÍOS / TÍAS": false,
  OTRO: false,
};

/**
 * Antecedentes de la planilla a partir de `datos_ficha` (o del respaldo embebido en
 * `observaciones_apoderado` de versiones anteriores). Sin antecedentes extendidos, los campos
 * Sí/No quedan vacíos (no se imprime un «NO» que nadie declaró) y la salud se toma de las
 * columnas de la postulación.
 */
export function antecedentesPlanilla(m: Matricula): AntecedentesPlanilla {
  const { ficha: f, tieneDatosExtendidos: hay } = extraerFichaExtendida(m);
  const sn = (b: boolean): SiNo => (hay ? (b ? "si" : "no") : "");
  const detalle = (b: boolean, d: string) => (hay && b ? d.trim() || "SI" : "");
  const persona = (p: typeof f.madre): PersonaFamiliar => ({
    nombre_completo: p.nombre_completo,
    rut: p.rut,
    fecha_nacimiento: p.fecha_nacimiento,
    profesion: p.profesion_oficio,
    nivel_educacional: p.nivel_educacional,
    direccion: p.direccion,
    telefono: p.telefono,
    correo: p.correo,
  });
  const vive = { ...VIVE_VACIO };
  if (hay) for (const o of f.vive_con_opciones) vive[o] = true;
  return {
    estudiante: {
      fono_contacto: f.estudiante_telefono,
      anio_ingreso: hay ? f.anio_ingreso : "",
      estudiante_nuevo: sn(f.es_estudiante_nuevo),
      curso_repetido: f.curso_repetido,
    },
    salud: {
      alergias: hay
        ? detalle(f.tiene_alergias, f.detalle_alergias)
        : (m.alergias_enfermedades ?? ""),
      medicamento: hay
        ? detalle(f.toma_medicamento, f.detalle_medicamento)
        : (m.medicamentos ?? ""),
      enfermedad_cronica: detalle(f.tiene_enfermedad_cronica, f.detalle_enfermedad_cronica),
      diagnostico_medico: detalle(f.tiene_diagnostico_medico, f.detalle_diagnostico_medico),
      impedimento_ed_fisica: sn(f.impedimento_ed_fisica),
      impedimento_motivo: f.impedimento_ed_fisica ? f.motivo_impedimento_ed_fisica : "",
    },
    pie: {
      entrega_carpeta: sn(f.entrega_carpeta_pie),
      credencial_discapacidad: hay ? f.credencial_discapacidad : "",
    },
    socioeconomico: {
      movilizacion_rural: sn(f.requiere_movilizacion_rural),
      sector: f.requiere_movilizacion_rural ? f.sector_movilizacion_rural : "",
      ascendencia_indigena: sn(f.ascendencia_indigena),
      pueblo: f.ascendencia_indigena ? f.pueblo_indigena : "",
      certificado_indigena: hay ? f.certificado_calidad_indigena : "",
      proceso_judicial: sn(f.proceso_judicial_vigente),
      detalle_judicial: f.proceso_judicial_vigente ? f.detalle_proceso_judicial.trim() : "",
      retiro: f.modalidad_retiro_jornada,
      almuerzo: f.modalidad_almuerzo,
      vive,
      vive_otro: hay && vive.OTRO ? f.vive_con_otro.trim() : "",
    },
    madre: hay ? persona(f.madre) : personaVacia(),
    padre: hay ? persona(f.padre) : personaVacia(),
    autorizados_retiro: (hay ? f.personas_autorizadas_retiro : []).filter(
      (a) => a.nombre.trim() || a.telefono.trim(),
    ),
    autorizaciones: {
      fotos_videos: sn(f.autoriza_fotos_videos),
      salidas_pedagogicas: sn(f.autoriza_salidas_pedagogicas),
      vacunacion: sn(f.autoriza_vacunacion_cesfam),
      evaluacion_especialista: sn(f.autoriza_evaluacion_especialista),
      adhesion_pei: sn(f.declara_adhesion_pei_rice_sae),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Llenado de la planilla
// ---------------------------------------------------------------------------------------------
export interface DatosColegioFicha {
  nombre: string;
  nombreOficial?: string;
  direccion?: string;
  telefono?: string;
}

export interface EntradaFicha {
  /** null = ficha en blanco */
  matricula: Matricula | null;
  colegio: DatosColegioFicha;
  /** Año escolar de la matrícula (título «FICHA MATRICULA ADMISIÓN <año>») */
  anio: number | null;
  /** Fecha de emisión (YYYY-MM-DD) */
  emision: string;
}

export interface FichaMatriculaModelo {
  vacia: boolean;
  encabezado: {
    nombre: string;
    direccion: string;
    telefono: string;
    titulo: string;
    /** Franja verde bajo el título: curso, número de matrícula y estado. */
    franja: string;
  };
  datos: Partial<Record<CeldaDato, string>>;
  casillas: Partial<Record<CeldaCasilla, boolean>>;
  pie: string;
}

/** Fecha como en la planilla: dd/mm/aaaa. */
export function fechaFicha(v: string | null | undefined): string {
  if (!v) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Edad cumplida a una fecha (YYYY-MM-DD), en años. */
export function edadAnios(nacimiento: string | null | undefined, fecha: string): number | null {
  if (!nacimiento || !/^\d{4}-\d{2}-\d{2}/.test(nacimiento) || !/^\d{4}-\d{2}-\d{2}/.test(fecha))
    return null;
  const [an, mn, dn] = nacimiento.slice(0, 10).split("-").map(Number);
  const [af, mf, df] = fecha.slice(0, 10).split("-").map(Number);
  let edad = af - an;
  if (mf < mn || (mf === mn && df < dn)) edad -= 1;
  return edad >= 0 && edad < 120 ? edad : null;
}

const SI_NO_TEXTO: Record<string, string> = { si: "SI", no: "NO" };
const run = (v: string | null | undefined) => (v ? formatRut(v) : "");
const unir = (...partes: (string | null | undefined)[]) =>
  partes
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");
const normal = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Si la madre o el padre no se completaron en los antecedentes y el apoderado titular es la madre
 * o el padre, se usan sus datos (así la planilla no queda vacía en ese bloque).
 */
function personaDesdeApoderado(
  m: Matricula,
  propia: PersonaFamiliar,
  parentesco: "madre" | "padre",
): PersonaFamiliar {
  if (Object.values(propia).some(Boolean)) return propia;
  if (normal(m.apoderado_titular_parentesco) !== parentesco) return propia;
  return {
    nombre_completo: unir(m.apoderado_titular_nombres, m.apoderado_titular_apellidos),
    rut: m.apoderado_titular_rut ?? "",
    fecha_nacimiento: "",
    profesion: m.apoderado_titular_ocupacion ?? "",
    nivel_educacional: m.apoderado_titular_nivel_estudios ?? "",
    direccion: m.apoderado_titular_direccion ?? "",
    telefono: m.apoderado_titular_telefono ?? "",
    correo: m.apoderado_titular_email ?? "",
  };
}

/** «Con quién vive» desde el texto libre de la postulación, si no se marcó en los antecedentes. */
function viveCon(m: Matricula, s: AntecedentesPlanilla["socioeconomico"]): boolean[] {
  const marcadas = [
    s.vive.PADRE,
    s.vive.MADRE,
    s.vive["ABUELO/A"],
    s.vive["TÍOS / TÍAS"],
    s.vive.OTRO,
  ];
  if (marcadas.some(Boolean)) return marcadas;
  const t = normal(m.estudiante_vive_con);
  if (!t) return [false, false, false, false, false];
  const ambos = /\bpadres\b|ambos/.test(t);
  const padre = ambos || /\bpadre\b|\bpapa\b/.test(t);
  const madre = ambos || /\bmadre\b|\bmama\b/.test(t);
  const abuelos = /abuel/.test(t);
  const tios = /\bti[oa]s?\b/.test(t);
  return [padre, madre, abuelos, tios, !(padre || madre || abuelos || tios)];
}

/** Arma los datos de la planilla (con datos o en blanco). */
export function construirFichaMatricula(e: EntradaFicha): FichaMatriculaModelo {
  const m = e.matricula;
  const encabezado = {
    nombre: (e.colegio.nombreOficial || e.colegio.nombre || "").toUpperCase(),
    direccion: (e.colegio.direccion ?? "").toUpperCase(),
    telefono: e.colegio.telefono ?? "",
    titulo: `FICHA MATRICULA ADMISIÓN ${e.anio ?? ""}`.trim(),
    franja: "",
  };
  if (!m) {
    return { vacia: true, encabezado, datos: { B21: "EDAD" }, casillas: {}, pie: "" };
  }
  const c = antecedentesPlanilla(m);
  const curso = m.cursos_asignado?.nombre || m.cursos_postula?.nombre || "";
  const franja = [
    curso && `CURSO: ${curso.toUpperCase()}`,
    m.numero_matricula ? `N° MATRÍCULA: ${m.numero_matricula}` : "",
    m.estado === "aprobada" ? "" : "FICHA NO OFICIALIZADA",
  ]
    .filter(Boolean)
    .join("   ·   ");
  // Edad a la fecha en que se completó la ficha (como en la planilla: «EDAD: 8 Años»)
  const edad = edadAnios(m.estudiante_fecha_nacimiento, m.created_at?.slice(0, 10) || e.emision);
  const madre = personaDesdeApoderado(m, c.madre, "madre");
  const padre = personaDesdeApoderado(m, c.padre, "padre");
  const vive = viveCon(m, c.socioeconomico);
  const s = c.socioeconomico;
  const sn = (v: string) => SI_NO_TEXTO[v] ?? "";
  const datos: Partial<Record<CeldaDato, string>> = {
    C9: unir(m.estudiante_nombres, m.estudiante_apellidos),
    C11: run(m.estudiante_rut),
    G11: fechaFicha(m.estudiante_fecha_nacimiento),
    C13: m.estudiante_direccion ?? "",
    C15: m.estudiante_comuna ?? "",
    C17: c.estudiante.fono_contacto || m.apoderado_titular_telefono || "",
    G17: m.estudiante_nacionalidad ?? "",
    B21: edad === null ? "EDAD" : `EDAD: ${edad} ${edad === 1 ? "Año" : "Años"}`,
    G21: c.salud.alergias,
    G23: c.salud.medicamento,
    G25: c.salud.enfermedad_cronica,
    G27: c.salud.diagnostico_medico,
    E29: sn(c.salud.impedimento_ed_fisica),
    G29: c.salud.impedimento_motivo,
    D33: m.colegio_procedencia ?? "",
    C35: c.estudiante.anio_ingreso,
    G35: sn(c.estudiante.estudiante_nuevo),
    D37: m.repite_grado ? "SI" : "NO",
    G37: m.repite_grado ? c.estudiante.curso_repetido : "",
    D39: m.es_pie ? "SI" : "NO",
    G39: m.es_pie ? (m.diagnostico_pie ?? "") : "",
    D42: sn(c.pie.entrega_carpeta),
    F46: sn(s.movilizacion_rural),
    H46: s.sector,
    F48: sn(s.ascendencia_indigena),
    H48: s.pueblo,
    F50: s.certificado_indigena === "en_tramite" ? "EN TRÁMITE" : sn(s.certificado_indigena),
    H52: sn(s.proceso_judicial),
    JUDICIAL_DETALLE: s.detalle_judicial,
    VIVE_OTRO: s.vive_otro ? `OTRO: ${s.vive_otro}` : "",
    G54: s.retiro,
    G59: s.almuerzo,
    C74: madre.nombre_completo,
    G74: padre.nombre_completo,
    C76: run(madre.rut),
    G76: run(padre.rut),
    C78: fechaFicha(madre.fecha_nacimiento),
    G78: fechaFicha(padre.fecha_nacimiento),
    C80: madre.profesion,
    G80: padre.profesion,
    C82: madre.nivel_educacional,
    G82: padre.nivel_educacional,
    C84: madre.direccion,
    G84: padre.direccion,
    C86: madre.telefono,
    G86: padre.telefono,
    C88: madre.correo,
    G88: padre.correo,
    // Apoderado titular (sin columna propia en la planilla): nombre, parentesco, RUN y contacto.
    APODERADO_TITULAR: [
      unir(m.apoderado_titular_nombres, m.apoderado_titular_apellidos),
      (m.apoderado_titular_parentesco ?? "").toUpperCase(),
      m.apoderado_titular_rut ? `RUN ${run(m.apoderado_titular_rut)}` : "",
      m.apoderado_titular_telefono ? `FONO ${m.apoderado_titular_telefono}` : "",
      m.apoderado_titular_email ?? "",
    ]
      .map((p) => p.trim())
      .filter(Boolean)
      .join(" · "),
    // Apoderado que firma (como «NOMBRE APODERADO» de la ficha del establecimiento) y su RUN.
    B104: [
      extraerFichaExtendida(m).ficha.nombre_apoderado_firma.trim() ||
        unir(m.apoderado_titular_nombres, m.apoderado_titular_apellidos),
      m.apoderado_titular_rut ? `RUN ${run(m.apoderado_titular_rut)}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
  c.autorizados_retiro.slice(0, MAX_AUTORIZADOS).forEach((a, i) => {
    const [n, t] = CELDAS_AUTORIZADOS[i];
    datos[n] = a.nombre;
    datos[t] = a.telefono;
  });
  const casillas: Partial<Record<CeldaCasilla, boolean>> = {
    G42: c.pie.credencial_discapacidad === "si",
    H42: c.pie.credencial_discapacidad === "no",
    I42: c.pie.credencial_discapacidad === "en_tramite",
    E57: vive[0],
    F57: vive[1],
    G57: vive[2],
    H57: vive[3],
    I57: vive[4],
    I92: c.autorizaciones.fotos_videos === "si",
    I94: c.autorizaciones.salidas_pedagogicas === "si",
    I96: c.autorizaciones.vacunacion === "si",
    I98: c.autorizaciones.evaluacion_especialista === "si",
    PEI: c.autorizaciones.adhesion_pei === "si",
  };
  return {
    vacia: false,
    encabezado: { ...encabezado, franja },
    datos,
    casillas,
    pie: `Emitida el ${fechaFicha(e.emision)} por HorarioES · Código ${m.codigo_seguimiento ?? ""}`,
  };
}

/** Nombre de archivo PDF sin tildes ni símbolos. */
export function nombreArchivoFicha(m: Matricula | null, anio: number | null): string {
  const base = m
    ? `Ficha_matricula_${anio ?? ""}_${m.estudiante_apellidos}_${m.estudiante_nombres}`
    : `Ficha_matricula_${anio ?? ""}_en_blanco`;
  return (
    base
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/_$/, "") + ".pdf"
  );
}
