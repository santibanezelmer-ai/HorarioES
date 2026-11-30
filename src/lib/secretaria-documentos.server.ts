// Incorporación de documentos por secretaría (v7, D16).
// La identidad sale del token validado por Supabase Auth; el colegio sale de la matrícula; el rol,
// la clasificación, el estado y los topes los valida emitir_subida_secretaria en SQL. La ruta la
// genera la base. El navegador sube con un token firmado sin upsert y luego confirma con el ticket.
import { randomBytes } from "node:crypto";
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
  type AdminEstricto,
} from "@/lib/supabase-admin-estricto.server";
import {
  ErrorPublico,
  ServicioNoDisponible,
  conConfiguracion,
} from "@/lib/errores-servidor.server";
import { claveSec } from "@/lib/limite-intentos.server";
import {
  moverValidarRegistrar,
  sha256Hex,
  type FilaReserva,
  type ResultadoSubida,
} from "@/lib/subidas-matricula.server";

export class SecretariaNoAutorizada extends Error {
  constructor() {
    super("Sin permiso para adjuntar documentos a esta matrícula");
    this.name = "SecretariaNoAutorizada";
  }
}

const MENSAJES: Record<string, string> = {
  estado_no_permitido: "La matrícula no admite documentos en su estado actual",
  datos_invalidos: "Datos del documento inválidos",
  limite_documentos: "La matrícula alcanzó el máximo de documentos",
  documentos_no_disponibles: "La recepción de documentos no está disponible en este momento",
  limitado: "Demasiadas subidas en poco tiempo; espera unos minutos",
};

function admin(): AdminEstricto {
  try {
    return getSupabaseAdminEstricto();
  } catch (e) {
    errorDeConfiguracion(e); // registra solo el código de motivo
    throw new ServicioNoDisponible();
  }
}

async function usuario(a: AdminEstricto, accessToken: string): Promise<string> {
  const { data, error } = await a.auth.getUser(accessToken);
  if (error || !data?.user) throw new SecretariaNoAutorizada();
  return data.user.id;
}

export interface SolicitudSubida {
  matriculaId: string;
  tipo: "nacimiento" | "notas" | "salud" | "otro";
  mime: string;
  tamano: number;
  nombre: string;
  sensible: boolean;
}

export async function incorporarDocumentoSecretariaImpl(accessToken: string, s: SolicitudSubida) {
  const a = admin();
  const userId = await usuario(a, accessToken);
  const clave = conConfiguracion(() => claveSec(userId)); // sin SEGUIMIENTO_SALT: 503
  const ticket = randomBytes(32).toString("base64url");
  const { data: r, error } = await a.rpc("emitir_subida_secretaria", {
    p_matricula_id: s.matriculaId,
    p_user_id: userId,
    p_clave_sec: clave,
    p_ticket_hash: sha256Hex(ticket),
    p_tipo: s.tipo,
    p_mime: s.mime,
    p_tamano: s.tamano,
    p_nombre: s.nombre,
    p_sensible: s.sensible,
  });
  if (error) throw new ServicioNoDisponible();
  const resultado = (r as { resultado?: string } | null)?.resultado;
  if (resultado === "no_autorizado") throw new SecretariaNoAutorizada();
  if (resultado !== "ok")
    throw new ErrorPublico(MENSAJES[resultado ?? ""] ?? "No fue posible preparar la subida");
  const ruta = (r as { ruta: string }).ruta;

  // Token firmado SIN upsert: no permite sobrescribir (V18).
  const { data: firma, error: fErr } = await a.storage
    .from("matriculas")
    .createSignedUploadUrl(ruta);
  if (fErr || !firma?.token) throw new ServicioNoDisponible();
  return { ticket, ruta, token: firma.token };
}

export async function confirmarDocumentoSecretariaImpl(accessToken: string, ticket: string) {
  const a = admin();
  const userId = await usuario(a, accessToken);
  const th = sha256Hex(ticket);
  const { data: filas, error } = await a.rpc("reservar_subidas_secretaria", {
    p_ticket_hash: th,
    p_user_id: userId,
  });
  if (error) throw new ServicioNoDisponible();
  const out: Record<string, ResultadoSubida> = {};
  for (const f of (filas ?? []) as Array<Omit<FilaReserva, "ticket_hash"> & { tipo_doc: string }>) {
    out[f.tipo_doc] = await moverValidarRegistrar(
      a,
      { ...f, ticket_hash: th },
      "secretaria",
      false,
    );
  }
  return out;
}
