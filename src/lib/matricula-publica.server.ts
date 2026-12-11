// Portal público de matrícula (v7, R2): envío de postulaciones, confirmación de documentos y
// seguimiento. Sin sesión: el navegador nunca escribe en tablas ni en Storage por sí mismo.
//  - Cliente administrador ESTRICTO (sin respaldos); configuración inválida → 503.
//  - Límites atómicos en SQL con claves HMAC (SEGUIMIENTO_SALT); sin salt → 503 (falla cerrado).
//  - Colegio, período, curso, estado y documentos los valida SQL. El navegador no envía ids de
//    colegio, matrícula ni rutas: las rutas las genera la base y se firman sin upsert.
//  - El seguimiento devuelve solo datos mínimos (sin RUT, salud, PIE, apoderados ni notas).
import { randomBytes } from "node:crypto";
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
  type AdminEstricto,
} from "@/lib/supabase-admin-estricto.server";
import { ServicioNoDisponible, conConfiguracion } from "@/lib/errores-servidor.server";
import { claveEnvio, claveIp, claveRut, exigirSalt } from "@/lib/limite-intentos.server";
import { estadoPortalMatriculaImpl } from "@/lib/portal-matricula.server";
import { evaluarEstadoPeriodo, fechaHoyChileISO } from "@/lib/periodos-matricula.shared";
import { moverValidarRegistrar, sha256Hex, type FilaReserva } from "@/lib/subidas-matricula.server";
import {
  normalizarCodigo,
  normalizarRut,
  type DatosPostulacion,
  type EntradaEnvio,
  type ResultadoDocumento,
  type SeguimientoPublico,
  type TipoDocumentoPublico,
} from "@/lib/matricula-publica.shared";
import {
  empaquetarObservacionesConFicha,
  limpiarFichaParaGuardar,
} from "@/lib/ficha-matricula-datos";

function admin(): AdminEstricto {
  try {
    return getSupabaseAdminEstricto();
  } catch (e) {
    errorDeConfiguracion(e); // registra solo el código de motivo
    throw new ServicioNoDisponible();
  }
}

// ── Envío ──────────────────────────────────────────────────────────────────────────────────────

export type ResultadoEnvioSql =
  | "mantenimiento"
  | "documentos_no_disponibles"
  | "documentos_invalidos"
  | "colegio_no_disponible"
  | "sin_periodo"
  | "curso_invalido"
  | "datos_invalidos"
  | "limitado";

export interface SubidaFirmada {
  tipo: TipoDocumentoPublico;
  ruta: string;
  token: string;
}

export { ServicioNoDisponible };

export type RespuestaEnvio =
  | {
      resultado: "ok";
      codigo_seguimiento: string;
      /** Solo si hay documentos: se usa una vez para confirmarlos. */
      ticket: string | null;
      subidas: SubidaFirmada[];
      /** Tipos cuya subida no se pudo firmar (la autorización vence y la recoge el cron). */
      sin_firma: TipoDocumentoPublico[];
      /** El seguimiento en línea exige el RUT del estudiante (D1). */
      seguimiento_en_linea: boolean;
    }
  | { resultado: ResultadoEnvioSql; mensaje?: string | null };

/** Código con apariencia real para el honeypot: el bot recibe un éxito falso y no se escribe nada. */
function codigoFalso(): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(8);
  return `MAT-${new Date().getUTCFullYear()}-${Array.from(b, (x) => a[x % a.length]).join("")}`;
}

/** Solo los campos de la lista blanca, con los RUT en el formato que ya usa el sistema. */
// ¿La base ya tiene `matriculas.datos_ficha` (migración 20261210120000)? Se consulta una vez por
// proceso; solo se recuerda la respuesta afirmativa.
let columnaDatosFicha = false;
async function baseTieneDatosFicha(a: AdminEstricto): Promise<boolean> {
  if (columnaDatosFicha) return true;
  const { error } = await a.from("matriculas").select("datos_ficha").limit(0);
  columnaDatosFicha = !error;
  return columnaDatosFicha;
}

function datosParaSql(d: DatosPostulacion, conColumna: boolean): Record<string, unknown> {
  const fmtRut = (r: string) => {
    const n = normalizarRut(r);
    if (!n) return "";
    const cuerpo = n.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${cuerpo}-${n.slice(-1)}`;
  };
  // Los antecedentes de la Ficha Admisión van en `datos_ficha` (crear_postulacion_publica los
  // guarda en la columna jsonb). Compatibilidad (LeonYaM): si la base aún no tiene esa columna, la
  // ficha también se embebe en `observaciones_apoderado` para no perderla.
  const fichaLimpia = d.datos_ficha ? limpiarFichaParaGuardar(d.datos_ficha) : undefined;
  const observacionesFinal =
    fichaLimpia && !conColumna
      ? empaquetarObservacionesConFicha(d.observaciones_apoderado, fichaLimpia)
      : d.observaciones_apoderado;
  return {
    ...d,
    estudiante_rut: d.estudiante_rut ? fmtRut(d.estudiante_rut) : "",
    apoderado_titular_rut: fmtRut(d.apoderado_titular_rut),
    apoderado_suplente_rut: d.apoderado_suplente_rut ? fmtRut(d.apoderado_suplente_rut) : "",
    diagnostico_pie: d.es_pie ? d.diagnostico_pie : "",
    observaciones_apoderado: observacionesFinal,
    ...(fichaLimpia ? { datos_ficha: fichaLimpia } : {}),
  };
}

export async function enviarPostulacionImpl(
  headers: Headers,
  e: EntradaEnvio,
): Promise<RespuestaEnvio> {
  // Honeypot: éxito falso sin consultar ni escribir nada.
  if (e.hp.trim() !== "") {
    return {
      resultado: "ok",
      codigo_seguimiento: codigoFalso(),
      ticket: null,
      subidas: [],
      sin_firma: [],
      seguimiento_en_linea: false,
    };
  }

  const a = admin();
  const clave = conConfiguracion(() => claveEnvio(headers)); // sin salt: 503 antes de tocar la base

  // Mantenimiento (B1). Si el estado no se puede leer, también se trata como mantenimiento.
  let estado: Awaited<ReturnType<typeof estadoPortalMatriculaImpl>>;
  try {
    estado = await estadoPortalMatriculaImpl();
  } catch {
    return { resultado: "mantenimiento", mensaje: null };
  }
  if (estado.modo !== "activo") return { resultado: "mantenimiento", mensaje: estado.mensaje };

  // Validación server-side de vigencia por fecha (America/Santiago) del período activo.
  // Evita que un envío directo o con reloj manipulado eluda fecha_inicio / fecha_fin.
  const { data: colegiosActivos } = await a
    .from("colegios")
    .select("id, slug, activo")
    .eq("activo", true);
  const slugNorm = e.slug.trim().toLowerCase();
  const colegioMatch = ((colegiosActivos ?? []) as { id: string; slug: string }[]).find(
    (c) => String(c.slug ?? "").trim().toLowerCase() === slugNorm
  );
  if (colegioMatch) {
    const { data: periodosActivos } = await a
      .from("periodos_matricula")
      .select("id, activo, anio, fecha_inicio, fecha_fin, created_at")
      .eq("colegio_id", colegioMatch.id)
      .eq("activo", true);
    const ordenados = (
      (periodosActivos ?? []) as {
        id: string;
        activo: boolean;
        anio: number;
        fecha_inicio: string;
        fecha_fin: string | null;
        created_at?: string;
      }[]
    ).sort((x, y) => {
      if (y.anio !== x.anio) return y.anio - x.anio;
      return String(y.created_at ?? "").localeCompare(String(x.created_at ?? ""));
    });
    const vigente = ordenados[0] ?? null;
    if (evaluarEstadoPeriodo(vigente, fechaHoyChileISO()) !== "abierto") {
      return { resultado: "sin_periodo" };
    }
  }

  const hayDocumentos = e.documentos.length > 0;
  const ticket = randomBytes(32).toString("base64url");
  const { data, error } = await a.rpc("crear_postulacion_publica", {
    p_slug: e.slug,
    p_clave_envio: clave,
    p_ticket_hash: sha256Hex(ticket),
    p_datos: datosParaSql(e.datos, e.datos.datos_ficha ? await baseTieneDatosFicha(a) : true),
    p_documentos: e.documentos,
  });
  if (error) throw new ServicioNoDisponible();

  const r = (data ?? {}) as {
    resultado?: string;
    codigo_seguimiento?: string;
    subidas?: Array<{ tipo: TipoDocumentoPublico; ruta: string }>;
  };
  if (r.resultado === "mantenimiento")
    return { resultado: "mantenimiento", mensaje: estado.mensaje };
  if (r.resultado !== "ok" || !r.codigo_seguimiento) {
    const conocidos: ResultadoEnvioSql[] = [
      "documentos_no_disponibles",
      "documentos_invalidos",
      "colegio_no_disponible",
      "sin_periodo",
      "curso_invalido",
      "datos_invalidos",
      "limitado",
    ];
    const res = conocidos.find((c) => c === r.resultado);
    if (!res) throw new ServicioNoDisponible();
    return { resultado: res };
  }

  // Firma de cada subida, sin upsert: el token no permite sobrescribir (V18).
  const subidas: SubidaFirmada[] = [];
  const sinFirma: TipoDocumentoPublico[] = [];
  for (const s of r.subidas ?? []) {
    const { data: firma, error: fErr } = await a.storage
      .from("matriculas")
      .createSignedUploadUrl(s.ruta);
    if (fErr || !firma?.token) sinFirma.push(s.tipo);
    else subidas.push({ tipo: s.tipo, ruta: s.ruta, token: firma.token });
  }

  return {
    resultado: "ok",
    codigo_seguimiento: r.codigo_seguimiento,
    ticket: hayDocumentos ? ticket : null,
    subidas,
    sin_firma: sinFirma,
    seguimiento_en_linea: normalizarRut(e.datos.estudiante_rut) !== null,
  };
}

// ── Confirmación pública ───────────────────────────────────────────────────────────────────────

/**
 * Confirma los documentos de una postulación: reserva (solo autorizaciones públicas del colegio
 * del slug y del ticket), mueve a una ruta final que solo conoce el servidor, descarga y valida
 * el archivo completo (tamaño, firma de formato, SHA-256) y registra con p_origen
 * 'postulacion_publica'. No necesita salt: el ticket es un secreto de 256 bits de un solo uso.
 */
export async function confirmarDocumentosPostulacionImpl(
  slug: string,
  ticket: string,
): Promise<Partial<Record<TipoDocumentoPublico, ResultadoDocumento>>> {
  const a = admin();
  const th = sha256Hex(ticket);
  const { data: filas, error } = await a.rpc("reservar_subidas_postulacion", {
    p_ticket_hash: th,
    p_slug: slug,
  });
  if (error) throw new ServicioNoDisponible();
  const out: Partial<Record<TipoDocumentoPublico, ResultadoDocumento>> = {};
  for (const f of (filas ?? []) as Array<Omit<FilaReserva, "ticket_hash"> & { tipo_doc: string }>) {
    out[f.tipo_doc as TipoDocumentoPublico] = await moverValidarRegistrar(
      a,
      { ...f, ticket_hash: th },
      "postulacion_publica",
      false,
    );
  }
  return out;
}

// ── Seguimiento ────────────────────────────────────────────────────────────────────────────────

export type RespuestaSeguimiento =
  { resultado: "ok"; datos: SeguimientoPublico } | { resultado: "no_encontrado" | "limitado" };

export async function consultarSeguimientoImpl(
  headers: Headers,
  slug: string,
  codigo: string,
  rut: string,
): Promise<RespuestaSeguimiento> {
  const a = admin();
  const rutNorm = normalizarRut(rut);
  const claves = conConfiguracion(() => {
    exigirSalt();
    return {
      ip: claveIp(headers),
      // Con un RUT inválido no hay clave por RUT: cuenta solo el límite por cliente, y SQL
      // responde no_encontrado igual que con cualquier otro dato incorrecto (sin oráculo).
      rut: rutNorm ? claveRut(slug, rutNorm) : null,
    };
  });

  const { data, error } = await a.rpc("seguimiento_publico", {
    p_slug: slug.trim().toLowerCase(),
    p_codigo: normalizarCodigo(codigo),
    p_rut: rutNorm ?? "",
    p_clave_ip: claves.ip,
    p_clave_rut: claves.rut,
  });
  if (error) throw new ServicioNoDisponible();
  const f = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!f || f.resultado === "no_encontrado") return { resultado: "no_encontrado" };
  if (f.resultado === "limitado") return { resultado: "limitado" };
  if (f.resultado !== "ok") throw new ServicioNoDisponible();

  const s = (k: string) => (f[k] == null ? null : String(f[k]));
  // Lista blanca explícita: aunque SQL devolviera más columnas, solo salen estas.
  return {
    resultado: "ok",
    datos: {
      codigo_seguimiento: String(f.codigo_seguimiento ?? ""),
      estado: String(f.estado ?? ""),
      estudiante_nombre: String(f.estudiante_nombre ?? ""),
      curso_postula: s("curso_postula"),
      curso_asignado: s("curso_asignado"),
      numero_matricula: s("numero_matricula"),
      motivo_observacion: s("motivo_observacion"),
      fecha_postulacion: s("fecha_postulacion"),
      actualizado_en: s("actualizado_en"),
    },
  };
}
