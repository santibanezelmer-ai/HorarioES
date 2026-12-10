// Estados, permisos, resultado de verificación y búsqueda del módulo Matrícula.
// La verificación con autoridad la hace la base de datos (public.verificar_matricula y
// public.aprobar_matricula). Aquí solo se interpreta su respuesta y se hacen revisiones previas
// del formulario presencial para avisar antes de guardar.
import type { Matricula, MatriculaEstado } from "@/lib/matricula.types";
import { cleanRut, validateRut } from "@/lib/rut";

/** Nombre visible de cada estado. «solicitada» es la ficha pendiente; «aprobada», la matriculada. */
export const ESTADO_MATRICULA: Record<MatriculaEstado, { etiqueta: string; descripcion: string }> =
  {
    borrador: { etiqueta: "Borrador", descripcion: "Aún no enviada al establecimiento" },
    solicitada: { etiqueta: "Pendiente", descripcion: "Recibida, sin revisar" },
    en_revision: { etiqueta: "En revisión", descripcion: "En revisión por secretaría o dirección" },
    observada: { etiqueta: "Observada", descripcion: "Requiere corregir datos o documentos" },
    verificada: {
      etiqueta: "Verificada",
      descripcion: "Revisada sin errores; lista para oficializar",
    },
    aprobada: { etiqueta: "Matriculada", descripcion: "Oficializada con número de matrícula" },
    rechazada: { etiqueta: "Rechazada", descripcion: "No aceptada" },
    retirada: { etiqueta: "Retirada", descripcion: "Matrícula retirada" },
  };

/** Orden de los estados en filtros y contadores. */
export const ORDEN_ESTADOS: MatriculaEstado[] = [
  "solicitada",
  "en_revision",
  "observada",
  "verificada",
  "aprobada",
  "rechazada",
  "retirada",
  "borrador",
];

/** Estados que todavía esperan una decisión (el listado «Pendientes»). */
export const ESTADOS_PENDIENTES: readonly MatriculaEstado[] = [
  "solicitada",
  "en_revision",
  "observada",
  "verificada",
];

/** Estados desde los que se puede verificar u oficializar (igual que en la base de datos). */
export function sePuedeOficializar(estado: MatriculaEstado): boolean {
  return ESTADOS_PENDIENTES.includes(estado);
}

// ---------------------------------------------------------------------------------------------
// Permisos (los decide la base de datos con mis_permisos_matricula)
// ---------------------------------------------------------------------------------------------
export interface PermisosMatricula {
  aprobar: boolean;
  verificar: boolean;
  delegar: boolean;
  autorizado_expresamente: boolean;
}

export const SIN_PERMISOS: PermisosMatricula = {
  aprobar: false,
  verificar: false,
  delegar: false,
  autorizado_expresamente: false,
};

export function leerPermisos(json: unknown): PermisosMatricula {
  if (!json || typeof json !== "object") return SIN_PERMISOS;
  const o = json as Record<string, unknown>;
  return {
    aprobar: o.aprobar === true,
    verificar: o.verificar === true,
    delegar: o.delegar === true,
    autorizado_expresamente: o.autorizado_expresamente === true,
  };
}

// ---------------------------------------------------------------------------------------------
// Resultado de la verificación
// ---------------------------------------------------------------------------------------------
export interface Hallazgo {
  codigo: string;
  campo: string | null;
  mensaje: string;
}

export interface ResultadoVerificacion {
  ok: boolean;
  errores: Hallazgo[];
  advertencias: Hallazgo[];
  revisadoEn: string | null;
  alumnoExistenteId: string | null;
}

function leerHallazgos(v: unknown): Hallazgo[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
    .map((h) => ({
      codigo: typeof h.codigo === "string" ? h.codigo : "otro",
      campo: typeof h.campo === "string" ? h.campo : null,
      mensaje: typeof h.mensaje === "string" ? h.mensaje : "Observación sin detalle",
    }));
}

/** Interpreta matriculas.verificacion o la respuesta de verificar_matricula. */
export function leerVerificacion(json: unknown): ResultadoVerificacion | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (typeof o.ok !== "boolean") return null;
  return {
    ok: o.ok,
    errores: leerHallazgos(o.errores),
    advertencias: leerHallazgos(o.advertencias),
    revisadoEn: typeof o.revisado_en === "string" ? o.revisado_en : null,
    alumnoExistenteId: typeof o.alumno_existente_id === "string" ? o.alumno_existente_id : null,
  };
}

/**
 * Mensaje legible de un error de Supabase. Las excepciones de las funciones de matrícula ya vienen
 * redactadas para el usuario; los permisos denegados se explican en lenguaje simple.
 */
export function mensajeErrorMatricula(err: unknown, porDefecto: string): string {
  const e = err as { message?: string; code?: string } | null;
  const msg = e?.message?.trim();
  if (!msg) return porDefecto;
  if (e?.code === "23505" || /uq_matricula_estudiante_periodo/.test(msg)) {
    return "Este estudiante ya tiene una ficha vigente en este período de matrícula";
  }
  if (/permission denied/i.test(msg)) {
    return "No tienes permiso para realizar esta acción en Matrícula";
  }
  return msg;
}

// ---------------------------------------------------------------------------------------------
// Revisión previa del formulario presencial (solo aviso: la base de datos vuelve a verificar)
// ---------------------------------------------------------------------------------------------
export interface DatosPresenciales {
  estudiante_nombres: string;
  estudiante_apellidos: string;
  estudiante_rut: string;
  estudiante_fecha_nacimiento: string;
  estudiante_direccion: string;
  estudiante_comuna: string;
  curso_id: string;
  apoderado_titular_nombres: string;
  apoderado_titular_apellidos: string;
  apoderado_titular_rut: string;
  apoderado_titular_telefono: string;
  apoderado_titular_email: string;
}

/** Errores que impiden guardar la ficha presencial (mínimo para registrarla). */
export function erroresParaGuardar(d: DatosPresenciales): string[] {
  const e: string[] = [];
  if (!d.estudiante_nombres.trim() || !d.estudiante_apellidos.trim()) {
    e.push("Ingresa nombres y apellidos del estudiante");
  }
  if (!d.curso_id) e.push("Selecciona el curso al que se matricula");
  if (!d.apoderado_titular_nombres.trim() || !d.apoderado_titular_apellidos.trim()) {
    e.push("Ingresa nombres y apellidos del apoderado titular");
  }
  if (!d.apoderado_titular_rut.trim()) e.push("Ingresa el RUN del apoderado titular");
  if (!d.apoderado_titular_telefono.trim()) e.push("Ingresa el teléfono del apoderado titular");
  return e;
}

/** Observaciones que impedirán oficializar (se muestran antes de enviar). */
export function observacionesParaOficializar(d: DatosPresenciales, hoy: string): string[] {
  const o: string[] = [];
  if (d.estudiante_rut.trim() && !validateRut(d.estudiante_rut)) {
    o.push("RUN del estudiante inválido: revisa el número y el dígito verificador");
  }
  if (d.apoderado_titular_rut.trim() && !validateRut(d.apoderado_titular_rut)) {
    o.push("RUN del apoderado titular inválido");
  }
  if (
    d.estudiante_rut.trim() &&
    d.apoderado_titular_rut.trim() &&
    cleanRut(d.estudiante_rut) === cleanRut(d.apoderado_titular_rut)
  ) {
    o.push("El RUN del apoderado es igual al del estudiante");
  }
  if (!d.estudiante_fecha_nacimiento) o.push("Falta la fecha de nacimiento del estudiante");
  else if (d.estudiante_fecha_nacimiento > hoy) o.push("La fecha de nacimiento es posterior a hoy");
  if (!d.estudiante_direccion.trim()) o.push("Falta el domicilio del estudiante");
  if (!d.estudiante_comuna.trim()) o.push("Falta la comuna del estudiante");
  const digitos = d.apoderado_titular_telefono.replace(/\D/g, "");
  if (d.apoderado_titular_telefono.trim() && (digitos.length < 8 || digitos.length > 12)) {
    o.push("Teléfono del apoderado con formato no válido (8 a 12 dígitos)");
  }
  if (
    d.apoderado_titular_email.trim() &&
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.apoderado_titular_email.trim())
  ) {
    o.push("Correo del apoderado con formato no válido");
  }
  return o;
}

// ---------------------------------------------------------------------------------------------
// Búsqueda y filtros del listado
// ---------------------------------------------------------------------------------------------
/** Minúsculas sin tildes ni espacios repetidos. */
export function normalizarTexto(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * ¿La matrícula coincide con lo escrito? Busca por nombre y apellidos del estudiante (sin tildes,
 * en cualquier orden), por RUN con o sin puntos y guion, por código de seguimiento y por apoderado.
 */
export function coincideBusqueda(m: Matricula, consulta: string): boolean {
  const q = normalizarTexto(consulta);
  if (!q) return true;
  const runConsulta = cleanRut(consulta);
  if (runConsulta.length >= 3 && /^\d+[\dK]?$/.test(runConsulta)) {
    if (cleanRut(m.estudiante_rut).includes(runConsulta)) return true;
  }
  const texto = normalizarTexto(
    [
      m.estudiante_nombres,
      m.estudiante_apellidos,
      m.codigo_seguimiento,
      m.apoderado_titular_nombres,
      m.apoderado_titular_apellidos,
      m.estudiante_rut,
    ].join(" "),
  );
  return q.split(" ").every((palabra) => texto.includes(palabra));
}

export interface FiltrosMatricula {
  consulta: string;
  cursoId: string;
  estado: "todas" | "pendientes" | MatriculaEstado;
  anio: number | null;
}

export function filtrarMatriculas(lista: readonly Matricula[], f: FiltrosMatricula): Matricula[] {
  return lista.filter((m) => {
    if (f.estado === "pendientes" && !ESTADOS_PENDIENTES.includes(m.estado)) return false;
    if (f.estado !== "todas" && f.estado !== "pendientes" && m.estado !== f.estado) return false;
    if (f.anio !== null && m.periodos_matricula?.anio !== f.anio) return false;
    if (f.cursoId && (m.curso_asignado_id || m.curso_postula_id) !== f.cursoId) return false;
    return coincideBusqueda(m, f.consulta);
  });
}
