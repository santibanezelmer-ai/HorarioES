// Procedimiento común de validación y registro de documentos subidos con token firmado (v7).
// Lo usan la confirmación de secretaría y, en R2, la confirmación pública y la reconciliación.
// Regla: ante un error desconocido NO se anula ni se borra nada; la reserva queda en
// 'validando' y la reconciliación la retoma. Solo se anula cuando el contenido es inválido.
import { createHash } from "node:crypto";
import type { AdminEstricto } from "@/lib/supabase-admin-estricto.server";
import { firmaCoincide } from "@/lib/firma-archivos.server";

export type Origen = "postulacion_publica" | "secretaria";
export type ResultadoSubida = "registrado" | "rechazado" | "revision" | "no_subido" | "pendiente";

export interface FilaReserva {
  autorizacion_id: string;
  ticket_hash: string;
  ruta_subida: string;
  ruta_final: string;
  mime_esperado: string;
  tamano_declarado: number;
}

export const sha256Hex = (datos: Uint8Array | string) =>
  createHash("sha256").update(datos).digest("hex");

const BUCKET = "matriculas";

function esNoEncontrado(e: { message?: string; statusCode?: string | number } | null): boolean {
  const m = (e?.message ?? "").toLowerCase();
  return (
    String(e?.statusCode ?? "") === "404" || m.includes("not found") || m.includes("no existe")
  );
}
function esDestinoExiste(e: { message?: string; statusCode?: string | number } | null): boolean {
  const m = (e?.message ?? "").toLowerCase();
  return (
    String(e?.statusCode ?? "") === "409" || m.includes("already exists") || m.includes("duplicate")
  );
}

async function identidad(admin: AdminEstricto, ruta: string) {
  const { data, error } = await admin.rpc("identidad_objeto_matricula", { p_ruta: ruta });
  if (error) return null;
  const f = Array.isArray(data) ? data[0] : data;
  if (!f) return null;
  return {
    objeto_id: (f.objeto_id ?? null) as string | null,
    objeto_version: (f.objeto_version ?? null) as string | null,
    etag: (f.etag ?? null) as string | null,
  };
}

async function anular(
  admin: AdminEstricto,
  f: FilaReserva,
  origen: Origen,
  motivo: string,
  encolarFinal: boolean,
) {
  await admin.rpc("anular_subida_postulacion", {
    p_autorizacion_id: f.autorizacion_id,
    p_ticket_hash: f.ticket_hash,
    p_origen: origen,
    p_motivo: motivo,
    p_encolar_final: encolarFinal,
  });
}

export async function moverValidarRegistrar(
  admin: AdminEstricto,
  f: FilaReserva,
  origen: Origen,
  yaMovido: boolean,
): Promise<ResultadoSubida> {
  if (!yaMovido) {
    const mv = await admin.storage.from(BUCKET).move(f.ruta_subida, f.ruta_final);
    if (mv.error) {
      if (esNoEncontrado(mv.error)) {
        await admin.rpc("liberar_subida_postulacion", {
          p_autorizacion_id: f.autorizacion_id,
          p_ticket_hash: f.ticket_hash,
          p_origen: origen,
        });
        return "no_subido";
      }
      if (esDestinoExiste(mv.error)) {
        await anular(admin, f, origen, "destino_ocupado", false); // nunca borrar el objeto ajeno
        return "rechazado";
      }
      return "pendiente";
    }
  }

  // 1) Identidad ANTES de descargar
  const id1 = await identidad(admin, f.ruta_final);
  if (!id1) return "pendiente";

  // 2) Descarga completa y validación del contenido
  const dl = await admin.storage.from(BUCKET).download(f.ruta_final);
  if (dl.error || !dl.data) return "pendiente";
  const bytes = new Uint8Array(await dl.data.arrayBuffer());
  if (
    bytes.length === 0 ||
    bytes.length !== Number(f.tamano_declarado) ||
    !firmaCoincide(bytes, f.mime_esperado)
  ) {
    await anular(admin, f, origen, "contenido", true);
    return "rechazado";
  }

  // 3) Registro: SQL exige que la identidad actual siga siendo id1 y que el origen coincida
  const args = {
    p_autorizacion_id: f.autorizacion_id,
    p_ticket_hash: f.ticket_hash,
    p_origen: origen,
    p_sha256: sha256Hex(bytes),
    p_tamano: bytes.length,
    p_objeto_id: id1.objeto_id,
    p_objeto_version: id1.objeto_version,
    p_etag: id1.etag,
  };
  let r = await admin.rpc("registrar_documento_postulacion", args);
  if (r.error) r = await admin.rpc("registrar_documento_postulacion", args); // idempotente
  const res = r.error ? null : (r.data as string | null);
  if (res === "registrado" || res === "rechazado" || res === "revision") return res;
  return "pendiente"; // no_encontrado, sin_reserva o error: nunca se borra aquí
}
