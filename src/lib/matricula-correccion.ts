// Corrección auditada de una matrícula oficializada (RPC corregir_matricula_oficializada,
// migración 20261210120200). La ficha oficializada no se edita directamente: se envían solo los
// campos que cambian, con un motivo, y queda el antes/después en matricula_correcciones.
import { validateRut } from "@/lib/rut";

export type TipoCampoCorreccion = "texto" | "rut" | "fecha" | "email" | "telefono" | "sino";

export interface CampoCorreccion {
  clave: string;
  etiqueta: string;
  tipo: TipoCampoCorreccion;
  grupo: "Estudiante" | "Apoderado titular" | "Apoderado suplente" | "Antecedentes";
  obligatorio?: boolean;
  /** La oficialización copió este dato a la nómina del curso: corregirlo también la actualiza. */
  nomina?: boolean;
}

/** Debe coincidir con matricula_priv.campos_corregibles() de la migración. */
export const CAMPOS_CORREGIBLES: readonly CampoCorreccion[] = [
  {
    clave: "estudiante_nombres",
    etiqueta: "Nombres",
    tipo: "texto",
    grupo: "Estudiante",
    obligatorio: true,
    nomina: true,
  },
  {
    clave: "estudiante_apellidos",
    etiqueta: "Apellidos",
    tipo: "texto",
    grupo: "Estudiante",
    obligatorio: true,
    nomina: true,
  },
  { clave: "estudiante_rut", etiqueta: "RUN", tipo: "rut", grupo: "Estudiante", nomina: true },
  {
    clave: "estudiante_fecha_nacimiento",
    etiqueta: "Fecha de nacimiento",
    tipo: "fecha",
    grupo: "Estudiante",
    nomina: true,
  },
  { clave: "estudiante_genero", etiqueta: "Género", tipo: "texto", grupo: "Estudiante" },
  {
    clave: "estudiante_nacionalidad",
    etiqueta: "Nacionalidad",
    tipo: "texto",
    grupo: "Estudiante",
  },
  { clave: "estudiante_direccion", etiqueta: "Domicilio", tipo: "texto", grupo: "Estudiante" },
  { clave: "estudiante_comuna", etiqueta: "Comuna", tipo: "texto", grupo: "Estudiante" },
  { clave: "estudiante_region", etiqueta: "Región", tipo: "texto", grupo: "Estudiante" },
  { clave: "estudiante_vive_con", etiqueta: "Vive con", tipo: "texto", grupo: "Estudiante" },
  {
    clave: "colegio_procedencia",
    etiqueta: "Establecimiento de procedencia",
    tipo: "texto",
    grupo: "Antecedentes",
  },
  { clave: "repite_grado", etiqueta: "Ha repetido curso", tipo: "sino", grupo: "Antecedentes" },
  { clave: "es_pie", etiqueta: "Requiere apoyo PIE", tipo: "sino", grupo: "Antecedentes" },
  { clave: "diagnostico_pie", etiqueta: "Diagnóstico PIE", tipo: "texto", grupo: "Antecedentes" },
  {
    clave: "prioritario_preferente",
    etiqueta: "Prioritario / preferente",
    tipo: "sino",
    grupo: "Antecedentes",
  },
  {
    clave: "prevision_salud",
    etiqueta: "Previsión de salud",
    tipo: "texto",
    grupo: "Antecedentes",
  },
  {
    clave: "alergias_enfermedades",
    etiqueta: "Alergias o enfermedades",
    tipo: "texto",
    grupo: "Antecedentes",
  },
  { clave: "medicamentos", etiqueta: "Medicamentos", tipo: "texto", grupo: "Antecedentes" },
  {
    clave: "observaciones_apoderado",
    etiqueta: "Observaciones del apoderado",
    tipo: "texto",
    grupo: "Antecedentes",
  },
  {
    clave: "apoderado_titular_nombres",
    etiqueta: "Nombres",
    tipo: "texto",
    grupo: "Apoderado titular",
    nomina: true,
  },
  {
    clave: "apoderado_titular_apellidos",
    etiqueta: "Apellidos",
    tipo: "texto",
    grupo: "Apoderado titular",
    nomina: true,
  },
  { clave: "apoderado_titular_rut", etiqueta: "RUN", tipo: "rut", grupo: "Apoderado titular" },
  {
    clave: "apoderado_titular_parentesco",
    etiqueta: "Parentesco",
    tipo: "texto",
    grupo: "Apoderado titular",
  },
  {
    clave: "apoderado_titular_telefono",
    etiqueta: "Teléfono",
    tipo: "telefono",
    grupo: "Apoderado titular",
    nomina: true,
  },
  {
    clave: "apoderado_titular_email",
    etiqueta: "Correo",
    tipo: "email",
    grupo: "Apoderado titular",
  },
  {
    clave: "apoderado_titular_direccion",
    etiqueta: "Dirección",
    tipo: "texto",
    grupo: "Apoderado titular",
  },
  {
    clave: "apoderado_titular_nivel_estudios",
    etiqueta: "Nivel educacional",
    tipo: "texto",
    grupo: "Apoderado titular",
  },
  {
    clave: "apoderado_titular_ocupacion",
    etiqueta: "Profesión u oficio",
    tipo: "texto",
    grupo: "Apoderado titular",
  },
  {
    clave: "apoderado_suplente_nombres",
    etiqueta: "Nombre",
    tipo: "texto",
    grupo: "Apoderado suplente",
  },
  { clave: "apoderado_suplente_rut", etiqueta: "RUN", tipo: "rut", grupo: "Apoderado suplente" },
  {
    clave: "apoderado_suplente_parentesco",
    etiqueta: "Parentesco",
    tipo: "texto",
    grupo: "Apoderado suplente",
  },
  {
    clave: "apoderado_suplente_telefono",
    etiqueta: "Teléfono",
    tipo: "telefono",
    grupo: "Apoderado suplente",
  },
  {
    clave: "apoderado_suplente_email",
    etiqueta: "Correo",
    tipo: "email",
    grupo: "Apoderado suplente",
  },
];

export const MOTIVO_MIN = 10;
export const MOTIVO_MAX = 500;

export type ValorCorreccion = string | boolean | null;

/** Valor de la ficha como texto editable ("" = sin dato; "si"/"no" para sí/no). */
export function valorEditable(campo: CampoCorreccion, valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  if (campo.tipo === "sino") return valor === true ? "si" : valor === false ? "no" : "";
  return String(valor);
}

function aValor(campo: CampoCorreccion, texto: string): ValorCorreccion {
  const t = texto.trim();
  if (campo.tipo === "sino") return t === "si" ? true : t === "no" ? false : null;
  return t === "" ? null : t;
}

/** Solo los campos que realmente cambian, con el tipo que espera la base de datos. */
export function cambiosCorreccion(
  original: Record<string, unknown>,
  editado: Record<string, string>,
): Record<string, ValorCorreccion> {
  const cambios: Record<string, ValorCorreccion> = {};
  for (const c of CAMPOS_CORREGIBLES) {
    if (!(c.clave in editado)) continue;
    const nuevo = aValor(c, editado[c.clave]);
    const antes = aValor(c, valorEditable(c, original[c.clave]));
    if (nuevo !== antes) cambios[c.clave] = nuevo;
  }
  return cambios;
}

export function erroresCorreccion(
  cambios: Record<string, ValorCorreccion>,
  motivo: string,
): string[] {
  const e: string[] = [];
  if (Object.keys(cambios).length === 0) e.push("No hay cambios respecto de la ficha oficializada");
  const m = motivo.trim().length;
  if (m < MOTIVO_MIN || m > MOTIVO_MAX)
    e.push(`Indique el motivo de la corrección (entre ${MOTIVO_MIN} y ${MOTIVO_MAX} caracteres)`);
  for (const c of CAMPOS_CORREGIBLES) {
    if (!(c.clave in cambios)) continue;
    const v = cambios[c.clave];
    const nombre = `${c.grupo}: ${c.etiqueta}`;
    if (v === null) {
      if (c.obligatorio) e.push(`${nombre} es obligatorio`);
      continue;
    }
    if (typeof v !== "string") continue;
    if (c.tipo === "rut" && !validateRut(v)) e.push(`${nombre} inválido`);
    if (c.tipo === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) e.push(`${nombre} inválido`);
    if (c.tipo === "telefono" && !/^[\d\s+()-]{8,20}$/.test(v)) e.push(`${nombre} inválido`);
    if (c.tipo === "fecha") {
      const d = new Date(`${v}T12:00:00`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        Number.isNaN(d.getTime()) ||
        d.toISOString().slice(0, 10) !== v
      )
        e.push(`${nombre} inválida`);
    }
  }
  return e;
}

/** Campos corregidos que también actualizan la nómina del curso. */
export function camposQueActualizanNomina(cambios: Record<string, ValorCorreccion>): string[] {
  return CAMPOS_CORREGIBLES.filter((c) => c.nomina && c.clave in cambios).map(
    (c) => `${c.grupo}: ${c.etiqueta}`,
  );
}

export function etiquetaCampo(clave: string): string {
  const c = CAMPOS_CORREGIBLES.find((x) => x.clave === clave);
  return c ? `${c.grupo}: ${c.etiqueta}` : clave;
}

/** Texto para mostrar un valor del historial. */
export function mostrarValor(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (v === true) return "Sí";
  if (v === false) return "No";
  return String(v);
}
