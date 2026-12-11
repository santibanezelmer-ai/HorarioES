// Validación compartida del portal público (R2). Sin dependencias de servidor: lo usan el
// formulario y las funciones de servidor. La validación definitiva la repite SQL
// (crear_postulacion_publica, consultar_estado_postulacion).
import { z } from "zod";
import { MIMES_PERMITIDOS, TAMANO_MAXIMO_DOCUMENTO } from "@/lib/matricula-documentos.shared";
import { FichaMatriculaExtendidaSchema } from "@/lib/ficha-matricula-datos";

/** RUT normalizado como en SQL (normalizar_rut): cuerpo + DV en mayúscula, o null si no es válido. */
export function normalizarRut(rut: string | null | undefined): string | null {
  const v = (rut ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
  if (v.length < 7 || v.length > 9) return null;
  const cuerpo = v.slice(0, -1);
  const dv = v.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return null;
  if (/^(\d)\1+$/.test(cuerpo) || Number(cuerpo) < 100000) return null;
  let suma = 0;
  let mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += mult * Number(cuerpo[i]);
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (suma % 11);
  const esperado = r === 11 ? "0" : r === 10 ? "K" : String(r);
  return esperado === dv ? cuerpo + dv : null;
}

/**
 * Fecha ISO real (no solo con formato válido) entre hace 30 años y hoy, como en SQL
 * (fecha_iso_valida con current_date en UTC). Devuelve false para 2026-02-30, 2026-13-01, etc.
 */
export function fechaNacimientoValida(iso: string, hoy: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [a, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return false;
  const max = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate());
  const min = Date.UTC(hoy.getUTCFullYear() - 30, hoy.getUTCMonth(), hoy.getUTCDate());
  return f.getTime() >= min && f.getTime() <= max;
}

/** Código de seguimiento como lo normaliza SQL: mayúsculas y sin espacios. */
export const normalizarCodigo = (c: string) => c.replace(/\s/g, "").toUpperCase();

export const SLUG = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const texto = (max: number) => z.string().trim().max(max);
const requerido = (max: number) => z.string().trim().min(1).max(max);
const opcionalRut = z
  .string()
  .trim()
  .max(20)
  .refine((v) => v === "" || normalizarRut(v) !== null, "RUT inválido");

/** Lista blanca de campos que acepta crear_postulacion_publica. Nada más llega a SQL. */
export const DatosPostulacion = z
  .object({
    estudiante_nombres: requerido(100),
    estudiante_apellidos: requerido(100),
    estudiante_rut: opcionalRut,
    estudiante_fecha_nacimiento: z
      .string()
      .trim()
      .refine((v) => v === "" || fechaNacimientoValida(v), "Fecha inválida"),
    estudiante_genero: texto(30),
    estudiante_nacionalidad: texto(60),
    estudiante_direccion: texto(200),
    estudiante_comuna: texto(100),
    estudiante_region: texto(100),
    estudiante_vive_con: texto(60),
    prevision_salud: texto(60),
    es_pie: z.boolean(),
    diagnostico_pie: texto(500),
    alergias_enfermedades: texto(500),
    medicamentos: texto(500),
    curso_postula_id: z.union([z.literal(""), z.string().uuid()]),
    colegio_procedencia: texto(150),
    repite_grado: z.boolean(),
    prioritario_preferente: z.boolean(),
    apoderado_titular_nombres: requerido(100),
    apoderado_titular_apellidos: texto(100),
    apoderado_titular_rut: z
      .string()
      .trim()
      .max(20)
      .refine((v) => normalizarRut(v) !== null, "RUT inválido"),
    apoderado_titular_parentesco: texto(60),
    apoderado_titular_telefono: requerido(30),
    apoderado_titular_email: z.union([z.literal(""), z.string().trim().email().max(150)]),
    apoderado_titular_direccion: texto(200),
    apoderado_titular_nivel_estudios: texto(80),
    apoderado_titular_ocupacion: texto(100),
    apoderado_suplente_nombres: texto(150),
    apoderado_suplente_rut: opcionalRut,
    apoderado_suplente_telefono: texto(30),
    apoderado_suplente_parentesco: texto(60),
    apoderado_suplente_email: z.union([z.literal(""), z.string().trim().email().max(150)]),
    observaciones_apoderado: texto(8000),
    datos_ficha: FichaMatriculaExtendidaSchema.optional(),
  })
  .strict();
export type DatosPostulacion = z.infer<typeof DatosPostulacion>;

export const TIPOS_DOCUMENTO_PUBLICO = ["nacimiento", "notas", "salud"] as const;
export type TipoDocumentoPublico = (typeof TIPOS_DOCUMENTO_PUBLICO)[number];

export const DocumentoDeclarado = z
  .object({
    tipo: z.enum(TIPOS_DOCUMENTO_PUBLICO),
    mime: z.enum(MIMES_PERMITIDOS),
    tamano: z.number().int().min(1).max(TAMANO_MAXIMO_DOCUMENTO),
    nombre: z.string().trim().min(1).max(150),
  })
  .strict();

export const EntradaEnvio = z
  .object({
    slug: SLUG,
    hp: z.string().max(200), // honeypot: debe venir vacío
    datos: DatosPostulacion,
    documentos: z
      .array(DocumentoDeclarado)
      .max(3)
      .refine((d) => new Set(d.map((x) => x.tipo)).size === d.length, "Tipo repetido"),
  })
  .strict();
export type EntradaEnvio = z.infer<typeof EntradaEnvio>;

export const EntradaSeguimiento = z
  .object({
    slug: SLUG,
    codigo: z.string().trim().min(1).max(40),
    rut: z.string().trim().min(1).max(20),
  })
  .strict();

/** Ticket: 32 bytes aleatorios en base64url (43 caracteres). */
export const TICKET = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const EntradaConfirmacion = z.object({ slug: SLUG, ticket: TICKET }).strict();

export type ResultadoDocumento =
  "registrado" | "rechazado" | "revision" | "no_subido" | "pendiente";

/** Respuesta del seguimiento: solo datos mínimos (sin RUT, salud, PIE, apoderados ni notas). */
export interface SeguimientoPublico {
  codigo_seguimiento: string;
  estado: string;
  estudiante_nombre: string;
  curso_postula: string | null;
  curso_asignado: string | null;
  numero_matricula: string | null;
  motivo_observacion: string | null;
  fecha_postulacion: string | null;
  actualizado_en: string | null;
}
