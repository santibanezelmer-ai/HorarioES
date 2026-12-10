// Ficha de matrícula imprimible, fiel a la planilla del establecimiento (Cuarto.xlsx,
// «FICHA MATRICULA ADMISIÓN»). La geometría (columnas, filas, bordes, rellenos y rótulos) está en
// src/lib/matricula-plantilla-cuarto.ts, generada desde la hoja en blanco de esa planilla.
//
// Aquí se definen:
//   · los antecedentes que la planilla pide y que la postulación no recoge, guardados en
//     `matriculas.ficha_complementaria` (jsonb);
//   · el llenado de cada celda de datos y casilla de la planilla a partir de la matrícula.
//
// Las columnas propias de `matriculas` (nombre, RUN, domicilio, salud, PIE, procedencia…) se leen
// de ahí; la ficha complementaria solo completa lo demás.
import type { Matricula } from "@/lib/matricula.types";
import type { CeldaCasilla, CeldaDato } from "@/lib/matricula-plantilla-cuarto";
import { formatRut, validateRut } from "@/lib/rut";

// ---------------------------------------------------------------------------------------------
// Antecedentes complementarios
// ---------------------------------------------------------------------------------------------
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

export interface FichaComplementaria {
  estudiante: {
    fono_contacto: string;
    anio_ingreso: string;
    estudiante_nuevo: SiNo;
    curso_repetido: string;
  };
  salud: {
    enfermedad_cronica: string;
    diagnostico_medico: string;
    impedimento_ed_fisica: SiNo;
    impedimento_motivo: string;
  };
  pie: {
    entrega_carpeta: SiNo;
    credencial_discapacidad: Credencial;
  };
  socioeconomico: {
    movilizacion_rural: SiNo;
    sector: string;
    ascendencia_indigena: SiNo;
    pueblo: string;
    certificado_indigena: SiNo;
    proceso_judicial: SiNo;
    retiro: string;
    almuerzo: string;
    vive_padre: SiNo;
    vive_madre: SiNo;
    vive_abuelos: SiNo;
    vive_tios: SiNo;
    vive_otro: SiNo;
  };
  madre: PersonaFamiliar;
  padre: PersonaFamiliar;
  autorizados_retiro: AutorizadoRetiro[];
  autorizaciones: {
    fotos_videos: SiNo;
    salidas_pedagogicas: SiNo;
    vacunacion: SiNo;
    evaluacion_especialista: SiNo;
  };
}

/** La planilla tiene tres filas para personas autorizadas a retirar. */
export const MAX_AUTORIZADOS = 3;

/** Opciones de las listas desplegables de la planilla. */
export const OPCIONES_RETIRO = ["TRANSPORTE ESCOLAR", "CON SU PADRE", "CON SU MADRE", "OTRO"];
export const OPCIONES_ALMUERZO = ["JUNAEB", "TRAE ALMUERZO DE CASA"];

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

export function fichaComplementariaVacia(): FichaComplementaria {
  return {
    estudiante: { fono_contacto: "", anio_ingreso: "", estudiante_nuevo: "", curso_repetido: "" },
    salud: {
      enfermedad_cronica: "",
      diagnostico_medico: "",
      impedimento_ed_fisica: "",
      impedimento_motivo: "",
    },
    pie: { entrega_carpeta: "", credencial_discapacidad: "" },
    socioeconomico: {
      movilizacion_rural: "",
      sector: "",
      ascendencia_indigena: "",
      pueblo: "",
      certificado_indigena: "",
      proceso_judicial: "",
      retiro: "",
      almuerzo: "",
      vive_padre: "",
      vive_madre: "",
      vive_abuelos: "",
      vive_tios: "",
      vive_otro: "",
    },
    madre: personaVacia(),
    padre: personaVacia(),
    autorizados_retiro: [],
    autorizaciones: {
      fotos_videos: "",
      salidas_pedagogicas: "",
      vacunacion: "",
      evaluacion_especialista: "",
    },
  };
}

const LARGO_TEXTO = 200;

function texto(v: unknown, largo = LARGO_TEXTO): string {
  return typeof v === "string" ? v.trim().slice(0, largo) : typeof v === "number" ? String(v) : "";
}
function siNo(v: unknown): SiNo {
  return v === "si" || v === "no" ? v : v === true ? "si" : v === false ? "no" : "";
}
function objeto(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** Tipo de cada campo complementario (decide cómo se lee, valida y edita). */
export type TipoCampo =
  | "texto"
  | "fecha"
  | "sino"
  | "casilla"
  | "credencial"
  | "rut"
  | "telefono"
  | "email"
  | "anio"
  | "opciones";

export interface CampoComplementario {
  grupo: "estudiante" | "salud" | "pie" | "socioeconomico" | "madre" | "padre" | "autorizaciones";
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  opciones?: string[];
}

const camposPersona = (grupo: "madre" | "padre"): CampoComplementario[] => [
  { grupo, clave: "nombre_completo", etiqueta: "Nombre completo", tipo: "texto" },
  { grupo, clave: "rut", etiqueta: "RUT", tipo: "rut" },
  { grupo, clave: "fecha_nacimiento", etiqueta: "Fecha nacimiento", tipo: "fecha" },
  { grupo, clave: "profesion", etiqueta: "Profesión u oficio", tipo: "texto" },
  { grupo, clave: "nivel_educacional", etiqueta: "Nivel educacional", tipo: "texto" },
  { grupo, clave: "direccion", etiqueta: "Dirección", tipo: "texto" },
  { grupo, clave: "telefono", etiqueta: "Teléfono", tipo: "telefono" },
  { grupo, clave: "correo", etiqueta: "Correo", tipo: "email" },
];

/** Campos del formulario «Antecedentes», con los rótulos de la planilla. */
export const GRUPOS_COMPLEMENTARIOS: {
  id: CampoComplementario["grupo"];
  titulo: string;
  campos: CampoComplementario[];
}[] = [
  {
    id: "estudiante",
    titulo: "Estudiante",
    campos: [
      { grupo: "estudiante", clave: "fono_contacto", etiqueta: "Fono contacto", tipo: "telefono" },
      { grupo: "estudiante", clave: "anio_ingreso", etiqueta: "Año de ingreso", tipo: "anio" },
      { grupo: "estudiante", clave: "estudiante_nuevo", etiqueta: "Estudiante nuevo/a", tipo: "sino" },
      { grupo: "estudiante", clave: "curso_repetido", etiqueta: "¿Cuál curso repitió?", tipo: "texto" },
    ],
  },
  {
    id: "salud",
    titulo: "Salud",
    campos: [
      { grupo: "salud", clave: "enfermedad_cronica", etiqueta: "Enfermedad crónica, ¿cuál?", tipo: "texto" },
      { grupo: "salud", clave: "diagnostico_medico", etiqueta: "Diagnóstico médico, ¿cuál?", tipo: "texto" },
      { grupo: "salud", clave: "impedimento_ed_fisica", etiqueta: "Impedimento para realizar Educación Física", tipo: "sino" },
      { grupo: "salud", clave: "impedimento_motivo", etiqueta: "Motivo", tipo: "texto" },
    ],
  },
  {
    id: "pie",
    titulo: "PIE",
    campos: [
      { grupo: "pie", clave: "entrega_carpeta", etiqueta: "Entrega carpeta PIE", tipo: "sino" },
      { grupo: "pie", clave: "credencial_discapacidad", etiqueta: "Tiene credencial de discapacidad", tipo: "credencial" },
    ],
  },
  {
    id: "socioeconomico",
    titulo: "Socioeconómicos",
    campos: [
      { grupo: "socioeconomico", clave: "movilizacion_rural", etiqueta: "Requiere movilización rural por subvención del Estado", tipo: "sino" },
      { grupo: "socioeconomico", clave: "sector", etiqueta: "Sector", tipo: "texto" },
      { grupo: "socioeconomico", clave: "ascendencia_indigena", etiqueta: "Se reconoce con ascendencia indígena", tipo: "sino" },
      { grupo: "socioeconomico", clave: "pueblo", etiqueta: "¿Cuál?", tipo: "texto" },
      { grupo: "socioeconomico", clave: "certificado_indigena", etiqueta: "Tiene certificado de calidad indígena", tipo: "sino" },
      { grupo: "socioeconomico", clave: "proceso_judicial", etiqueta: "Proceso judicial vigente vinculado al estudiante", tipo: "sino" },
      { grupo: "socioeconomico", clave: "retiro", etiqueta: "Al término de la jornada se retirará", tipo: "opciones", opciones: ["", ...OPCIONES_RETIRO] },
      { grupo: "socioeconomico", clave: "vive_padre", etiqueta: "Vive con: padre", tipo: "casilla" },
      { grupo: "socioeconomico", clave: "vive_madre", etiqueta: "Vive con: madre", tipo: "casilla" },
      { grupo: "socioeconomico", clave: "vive_abuelos", etiqueta: "Vive con: abuelo/a", tipo: "casilla" },
      { grupo: "socioeconomico", clave: "vive_tios", etiqueta: "Vive con: tíos / tías", tipo: "casilla" },
      { grupo: "socioeconomico", clave: "vive_otro", etiqueta: "Vive con: otro", tipo: "casilla" },
      { grupo: "socioeconomico", clave: "almuerzo", etiqueta: "Modalidad de almuerzo", tipo: "opciones", opciones: ["", ...OPCIONES_ALMUERZO] },
    ],
  },
  { id: "madre", titulo: "Datos de la madre", campos: camposPersona("madre") },
  { id: "padre", titulo: "Datos del padre", campos: camposPersona("padre") },
  {
    id: "autorizaciones",
    titulo: "Autorizaciones",
    campos: [
      { grupo: "autorizaciones", clave: "fotos_videos", etiqueta: "Fotografías y videos con fines pedagógicos, artísticos y/o culturales", tipo: "casilla" },
      { grupo: "autorizaciones", clave: "salidas_pedagogicas", etiqueta: "Salidas pedagógicas dentro de la comuna", tipo: "casilla" },
      { grupo: "autorizaciones", clave: "vacunacion", etiqueta: "Procesos de vacunación obligatorios (CESFAM)", tipo: "casilla" },
      { grupo: "autorizaciones", clave: "evaluacion_especialista", etiqueta: "Evaluación de especialista (fonoaudiólogo, psicólogo, ed. diferencial)", tipo: "casilla" },
    ],
  },
];

function definicion(grupo: string, clave: string): CampoComplementario | undefined {
  return GRUPOS_COMPLEMENTARIOS.find((g) => g.id === grupo)?.campos.find((c) => c.clave === clave);
}

function leerValor(def: CampoComplementario | undefined, v: unknown): string {
  const tipo = def?.tipo;
  if (tipo === "sino" || tipo === "casilla") return siNo(v);
  if (tipo === "credencial") return v === "si" || v === "no" || v === "en_tramite" ? v : "";
  if (tipo === "opciones") {
    const t = texto(v).toUpperCase();
    return def?.opciones?.includes(t) ? t : "";
  }
  if (tipo === "anio") {
    const t = texto(v);
    return /^\d{4}$/.test(t) ? t : "";
  }
  if (tipo === "fecha") {
    const t = texto(v);
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
  }
  return texto(v);
}

/** Copia solo las claves conocidas del grupo, con su tipo. */
function leerGrupo<T extends object>(grupo: string, base: T, bruto: unknown): T {
  const o = objeto(bruto);
  const salida: Record<string, string> = { ...(base as Record<string, string>) };
  for (const k of Object.keys(salida)) salida[k] = leerValor(definicion(grupo, k), o[k]);
  return salida as T;
}

/** Lee `ficha_complementaria` sin fallar: claves desconocidas se ignoran y faltantes quedan vacías. */
export function leerFichaComplementaria(json: unknown): FichaComplementaria {
  const v = fichaComplementariaVacia();
  const o = objeto(json);
  const autorizados = Array.isArray(o.autorizados_retiro) ? o.autorizados_retiro : [];
  return {
    estudiante: leerGrupo("estudiante", v.estudiante, o.estudiante),
    salud: leerGrupo("salud", v.salud, o.salud),
    pie: leerGrupo("pie", v.pie, o.pie),
    socioeconomico: leerGrupo("socioeconomico", v.socioeconomico, o.socioeconomico),
    madre: leerGrupo("madre", v.madre, o.madre),
    padre: leerGrupo("padre", v.padre, o.padre),
    autorizados_retiro: autorizados
      .slice(0, MAX_AUTORIZADOS)
      .map((a) => {
        const x = objeto(a);
        return { nombre: texto(x.nombre, 120), telefono: texto(x.telefono, 30) };
      })
      .filter((a) => a.nombre || a.telefono),
    autorizaciones: leerGrupo("autorizaciones", v.autorizaciones, o.autorizaciones),
  };
}

/** Valor de un campo complementario. */
export function leerCampoComplementario(f: FichaComplementaria, c: CampoComplementario): string {
  return (f[c.grupo] as unknown as Record<string, string>)[c.clave] ?? "";
}

const TELEFONO = /^[\d\s+()-]{8,20}$/;

/** Errores de formato antes de guardar los antecedentes (RUT, correo, teléfono y año). */
export function erroresAntecedentes(f: FichaComplementaria): string[] {
  const e: string[] = [];
  for (const g of GRUPOS_COMPLEMENTARIOS) {
    for (const c of g.campos) {
      const v = leerCampoComplementario(f, c).trim();
      if (!v) continue;
      if (c.tipo === "rut" && !validateRut(v)) e.push(`${g.titulo}: RUT inválido`);
      if (c.tipo === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
        e.push(`${g.titulo}: correo inválido`);
      if (c.tipo === "telefono" && !TELEFONO.test(v)) e.push(`${g.titulo}: teléfono inválido`);
    }
  }
  const anio = f.estudiante.anio_ingreso;
  if (anio && (Number(anio) < 1990 || Number(anio) > 2100))
    e.push("Estudiante: año de ingreso inválido");
  f.autorizados_retiro.forEach((a, i) => {
    if (a.telefono.trim() && !TELEFONO.test(a.telefono))
      e.push(`Autorizado ${i + 1}: teléfono inválido`);
  });
  return e;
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
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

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
function viveCon(m: Matricula, s: FichaComplementaria["socioeconomico"]): boolean[] {
  const marcadas = [s.vive_padre, s.vive_madre, s.vive_abuelos, s.vive_tios, s.vive_otro];
  if (marcadas.some((x) => x === "si")) return marcadas.map((x) => x === "si");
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
  const c = leerFichaComplementaria(m.ficha_complementaria);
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
    G21: m.alergias_enfermedades ?? "",
    G23: m.medicamentos ?? "",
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
    F50: sn(s.certificado_indigena),
    H52: sn(s.proceso_judicial),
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
  };
  const filasAut: [CeldaDato, CeldaDato][] = [
    ["B64", "F64"],
    ["B65", "F65"],
    ["B66", "F66"],
  ];
  c.autorizados_retiro.forEach((a, i) => {
    const [n, t] = filasAut[i];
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
