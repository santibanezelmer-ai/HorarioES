// Descarga firmada de documentos de matrícula (v7, R1).
// Reglas: rol en EL colegio del documento; sensibles solo admin/dirección/UTP; sin excepción de
// superadmin (D11); nunca se firma con discrepancia de integridad; la solicitud se registra en
// documento_accesos ANTES de firmar (si el registro falla, no hay URL). Se registran solicitudes,
// no descargas completadas.
import {
  errorDeConfiguracion,
  getSupabaseAdminEstricto,
  type AdminEstricto,
} from "@/lib/supabase-admin-estricto.server";

const TTL_SEGUNDOS = 60;
const PERMITIDOS_SENSIBLE = ["admin", "direccion", "utp"];
const PERMITIDOS_NO_SENSIBLE = ["admin", "direccion", "utp", "inspectoria"];

export class NoAutorizado extends Error {
  constructor() {
    super("No autorizado");
    this.name = "NoAutorizado";
  }
}
export class DocumentoNoDisponible extends Error {
  constructor(msg = "Documento no disponible") {
    super(msg);
    this.name = "DocumentoNoDisponible";
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function storageColegioId(ruta: string | null | undefined): string | null {
  const primero = (ruta ?? "").split("/")[0];
  return UUID_RE.test(primero) ? primero.toLowerCase() : null;
}

function nombreSeguro(nombre: string | null | undefined): string {
  const limpio = (nombre ?? "documento")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim()
    .slice(0, 120);
  return limpio || "documento";
}

interface Identidad {
  objeto_id: string | null;
  objeto_version: string | null;
  etag: string | null;
  tamano: number | null;
}

async function identidad(admin: AdminEstricto, ruta: string): Promise<Identidad | null> {
  const { data, error } = await admin.rpc("identidad_objeto_matricula", { p_ruta: ruta });
  if (error) throw new Error("No fue posible verificar el documento");
  const fila = Array.isArray(data) ? data[0] : data;
  if (!fila) return null;
  return {
    objeto_id: fila.objeto_id ?? null,
    objeto_version: fila.objeto_version ?? null,
    etag: fila.etag ?? null,
    tamano: fila.tamano == null ? null : Number(fila.tamano),
  };
}

export async function obtenerUrlDocumentoImpl(accessToken: string, documentoId: string) {
  let admin: AdminEstricto;
  try {
    admin = getSupabaseAdminEstricto();
  } catch (e) {
    throw errorDeConfiguracion(e);
  }

  const { data: u, error: uErr } = await admin.auth.getUser(accessToken);
  if (uErr || !u?.user) throw new NoAutorizado();
  const userId = u.user.id;

  const { data: doc, error: dErr } = await admin
    .from("matricula_documentos")
    .select(
      "id, matricula_id, colegio_id, sensible, archivo_path, nombre_archivo, origen, integridad, objeto_id, objeto_version, etag, tamano_bytes",
    )
    .eq("id", documentoId)
    .maybeSingle();
  if (dErr || !doc?.colegio_id) throw new NoAutorizado();

  const { data: mat } = await admin
    .from("matriculas")
    .select("colegio_id")
    .eq("id", doc.matricula_id)
    .maybeSingle();
  if (!mat || mat.colegio_id !== doc.colegio_id) throw new NoAutorizado();

  const registrar = (
    resultado: "url_emitida" | "denegado" | "integridad_fallida",
    expira?: string,
  ) =>
    admin.from("documento_accesos").insert({
      documento_id: doc.id,
      colegio_id: doc.colegio_id,
      user_id: userId,
      sensible: !!doc.sensible,
      resultado,
      url_expira_en: expira ?? null,
    });

  const { data: roles } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("colegio_id", doc.colegio_id);
  const permitidos = doc.sensible ? PERMITIDOS_SENSIBLE : PERMITIDOS_NO_SENSIBLE;
  if (!(roles ?? []).some((r: { role: string }) => permitidos.includes(r.role))) {
    await registrar("denegado");
    throw new NoAutorizado();
  }

  const ruta: string | null = doc.archivo_path ?? null;
  if (!ruta) throw new DocumentoNoDisponible("Disponible después del mantenimiento");
  if (storageColegioId(ruta) !== String(doc.colegio_id).toLowerCase()) {
    await registrar("denegado");
    throw new NoAutorizado();
  }

  if (doc.integridad === "alterado" || doc.integridad === "faltante") {
    await registrar("integridad_fallida");
    throw new DocumentoNoDisponible("Documento no disponible: se detectó un cambio en el archivo");
  }

  if (doc.origen !== "legado") {
    const id = await identidad(admin, ruta);
    const coincide =
      !!id &&
      doc.objeto_version != null &&
      doc.etag != null &&
      id.objeto_id === doc.objeto_id &&
      id.objeto_version === doc.objeto_version &&
      id.etag === doc.etag &&
      id.tamano === Number(doc.tamano_bytes);
    if (!coincide) {
      await admin
        .from("matricula_documentos")
        .update({
          integridad: id ? "alterado" : "faltante",
          integridad_verificada_en: new Date().toISOString(),
        })
        .eq("id", doc.id);
      await registrar("integridad_fallida");
      throw new DocumentoNoDisponible(
        "Documento no disponible: se detectó un cambio en el archivo",
      );
    }
  }

  const expira = new Date(Date.now() + TTL_SEGUNDOS * 1000).toISOString();
  const reg = await registrar("url_emitida", expira);
  if (reg.error) throw new Error("Servicio temporalmente no disponible");

  const { data: firmada, error: sErr } = await admin.storage
    .from("matriculas")
    .createSignedUrl(ruta, TTL_SEGUNDOS, { download: nombreSeguro(doc.nombre_archivo) });
  if (sErr || !firmada?.signedUrl) throw new Error("Servicio temporalmente no disponible");
  return { url: firmada.signedUrl, sinVerificacion: doc.origen === "legado" };
}
