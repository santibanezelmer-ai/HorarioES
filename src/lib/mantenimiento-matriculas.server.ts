// Mantenimiento de documentos de matrícula (v7, R2, D14/D17). Lo ejecuta solo el cron.
//  1. Reconciliación de reservas detenidas y rescate de subidas sin confirmar.
//  2. Programación de la limpieza de autorizaciones terminadas.
//  3. Borrados de Storage con arrendamiento y confirmación contra storage.objects.
//  4. Auditoría de identidad de los documentos registrados.
//  5. Una vez al día: verificación de contenido (SHA-256) de una muestra y recuento de objetos
//     del bucket que no pertenecen a ningún documento, autorización ni borrado (AV25; solo informa).
// Registra únicamente conteos y códigos de error: nunca rutas, nombres, RUT ni datos personales.
import { createHash, randomUUID } from "node:crypto";
import type { AdminEstricto } from "@/lib/supabase-admin-estricto.server";
import {
  moverValidarRegistrar,
  type Origen,
  type ResultadoSubida,
} from "@/lib/subidas-matricula.server";

const BUCKET = "matriculas";

export interface ResultadoMantenimiento {
  reconciliadas: number;
  registradas: number;
  rechazadas: number;
  revision: number;
  pendientes: number;
  programadas: number;
  borrados_intentados: number;
  auditadas: number;
  alteradas: number;
  faltantes: number;
  contenido_verificado: number;
  contenido_alterado: number;
  objetos_ajenos: number | null;
  objetos_ajenos_truncado: boolean;
  diario: boolean;
  tiempo_agotado: boolean;
  errores: string[]; // solo códigos de paso
}

export function resultadoVacio(): ResultadoMantenimiento {
  return {
    reconciliadas: 0,
    registradas: 0,
    rechazadas: 0,
    revision: 0,
    pendientes: 0,
    programadas: 0,
    borrados_intentados: 0,
    auditadas: 0,
    alteradas: 0,
    faltantes: 0,
    contenido_verificado: 0,
    contenido_alterado: 0,
    objetos_ajenos: null,
    objetos_ajenos_truncado: false,
    diario: false,
    tiempo_agotado: false,
    errores: [],
  };
}

interface FilaReconciliacion {
  autorizacion_id: string;
  ticket_hash: string;
  origen: Origen;
  ruta_subida: string;
  ruta_final: string;
  mime_esperado: string;
  tamano_declarado: number;
  existe_subida: boolean;
  existe_final: boolean;
  vencida: boolean;
}

function contar(r: ResultadoMantenimiento, res: ResultadoSubida) {
  if (res === "registrado") r.registradas++;
  else if (res === "rechazado" || res === "no_subido") r.rechazadas++;
  else if (res === "revision") r.revision++;
  else r.pendientes++;
}

// 1) Reconciliación ---------------------------------------------------------------------------
export async function reconciliar(
  admin: AdminEstricto,
  r: ResultadoMantenimiento,
  hasta: number,
): Promise<void> {
  const { data, error } = await admin.rpc("reconciliar_reservas", { p_max: 20 });
  if (error) {
    r.errores.push("reconciliar_reservas");
    return;
  }
  for (const f of (data ?? []) as FilaReconciliacion[]) {
    // Una fila ya reservada que no alcanza a procesarse se retoma en la próxima ejecución
    // (reconciliar_reservas la vuelve a entregar pasados 15 minutos).
    if (Date.now() > hasta) {
      r.tiempo_agotado = true;
      break;
    }
    r.reconciliadas++;
    const fila = {
      autorizacion_id: f.autorizacion_id,
      ticket_hash: f.ticket_hash,
      ruta_subida: f.ruta_subida,
      ruta_final: f.ruta_final,
      mime_esperado: f.mime_esperado,
      tamano_declarado: Number(f.tamano_declarado),
    };
    let res: ResultadoSubida;
    if (f.existe_final) res = await moverValidarRegistrar(admin, fila, f.origen, true);
    else if (f.existe_subida) res = await moverValidarRegistrar(admin, fila, f.origen, false);
    else {
      // Sin objeto en ninguna ruta: se anula sin encolar la final (no existe). Una subida tardía
      // se recogerá como resto cuando venza el token.
      const { error: aErr } = await admin.rpc("anular_subida_postulacion", {
        p_autorizacion_id: f.autorizacion_id,
        p_ticket_hash: f.ticket_hash,
        p_origen: f.origen,
        p_motivo: "sin_objeto",
        p_encolar_final: false,
      });
      res = aErr ? "pendiente" : "rechazado";
    }
    contar(r, res);
  }
}

// 2) y 3) Limpieza y borrados -----------------------------------------------------------------
export async function limpiar(
  admin: AdminEstricto,
  r: ResultadoMantenimiento,
  hasta: number,
): Promise<void> {
  if (Date.now() > hasta) return void (r.tiempo_agotado = true);
  const p = await admin.rpc("programar_limpieza_autorizaciones", { p_max: 50 });
  if (p.error) r.errores.push("programar_limpieza");
  else r.programadas = Number(p.data ?? 0);

  if (Date.now() > hasta) return void (r.tiempo_agotado = true);
  const t = await admin.rpc("tomar_borrados", { p_max: 50 });
  if (t.error) {
    r.errores.push("tomar_borrados");
    return;
  }
  const rutas = ((t.data ?? []) as Array<{ ruta: string } | string>)
    .map((x) => (typeof x === "string" ? x : x.ruta))
    .filter((x): x is string => typeof x === "string" && x.length > 0);
  if (rutas.length === 0) return;
  const { error: rmErr } = await admin.storage.from(BUCKET).remove(rutas);
  // confirmar_borrados marca 'borrado' solo las rutas que ya no existen en storage.objects;
  // el resto vuelve a la cola con espera exponencial. El mensaje de error no incluye rutas.
  const c = await admin.rpc("confirmar_borrados", {
    p_rutas: rutas,
    p_error: rmErr ? "remove_fallido" : null,
  });
  if (c.error) r.errores.push("confirmar_borrados");
  if (rmErr) r.errores.push("remove");
  r.borrados_intentados = rutas.length;
}

// 4) Auditoría de identidad -------------------------------------------------------------------
export async function auditarIdentidad(
  admin: AdminEstricto,
  r: ResultadoMantenimiento,
  hasta: number,
): Promise<void> {
  if (Date.now() > hasta) return void (r.tiempo_agotado = true);
  const { data, error } = await admin.rpc("auditar_integridad_documentos", { p_max: 200 });
  if (error) {
    r.errores.push("auditar_integridad");
    return;
  }
  for (const x of (data ?? []) as Array<{ resultado: string }>) {
    r.auditadas++;
    if (x.resultado === "alterado") r.alteradas++;
    else if (x.resultado === "faltante") r.faltantes++;
  }
}

// 5a) Verificación de contenido de una muestra ------------------------------------------------
async function identidad(admin: AdminEstricto, ruta: string) {
  const { data, error } = await admin.rpc("identidad_objeto_matricula", { p_ruta: ruta });
  if (error) return null;
  const f = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!f) return null;
  return {
    id: (f.objeto_id ?? null) as string | null,
    version: (f.objeto_version ?? null) as string | null,
    etag: (f.etag ?? null) as string | null,
  };
}

export async function verificarContenidoMuestra(
  admin: AdminEstricto,
  r: ResultadoMantenimiento,
  hasta: number,
  maximo = 5,
): Promise<void> {
  const { data, error } = await admin
    .from("matricula_documentos")
    .select("id, archivo_path")
    .neq("origen", "legado")
    .eq("integridad", "ok")
    .not("archivo_path", "is", null)
    .order("contenido_verificado_en", { ascending: true, nullsFirst: true })
    .limit(maximo);
  if (error) {
    r.errores.push("muestra_contenido");
    return;
  }
  for (const d of (data ?? []) as Array<{ id: string; archivo_path: string }>) {
    if (Date.now() > hasta) return void (r.tiempo_agotado = true);
    const antes = await identidad(admin, d.archivo_path);
    if (!antes) continue; // la auditoría de identidad marca 'faltante'
    const dl = await admin.storage.from(BUCKET).download(d.archivo_path);
    if (dl.error || !dl.data) continue; // transitorio: se reintenta otro día
    const bytes = new Uint8Array(await dl.data.arrayBuffer());
    const sha = createHash("sha256").update(bytes).digest("hex");
    const despues = await identidad(admin, d.archivo_path);
    const v = await admin.rpc("registrar_verificacion_contenido", {
      p_documento_id: d.id,
      p_sha256: sha,
      p_id_antes: antes.id,
      p_version_antes: antes.version,
      p_etag_antes: antes.etag,
      p_id_despues: despues?.id ?? null,
      p_version_despues: despues?.version ?? null,
      p_etag_despues: despues?.etag ?? null,
    });
    if (v.error) {
      r.errores.push("verificacion_contenido");
      continue;
    }
    if (v.data === "ok") r.contenido_verificado++;
    else if (v.data === "alterado") r.contenido_alterado++;
  }
}

// 5b) Objetos ajenos al circuito (solo recuento; nunca se borran) -----------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function listarCarpeta(admin: AdminEstricto, prefijo: string) {
  const { data, error } = await admin.storage.from(BUCKET).list(prefijo, { limit: 1000 });
  if (error) return null;
  return (data ?? []) as Array<{ name: string; id: string | null }>;
}

async function conocidas(admin: AdminEstricto, rutas: string[]): Promise<Set<string>> {
  const s = new Set<string>();
  for (let i = 0; i < rutas.length; i += 100) {
    const lote = rutas.slice(i, i + 100);
    const consultas = [
      admin.from("matricula_documentos").select("archivo_path").in("archivo_path", lote),
      admin.from("matricula_subidas_autorizadas").select("ruta_subida").in("ruta_subida", lote),
      admin.from("matricula_subidas_autorizadas").select("ruta_final").in("ruta_final", lote),
      admin.from("matricula_storage_borrados").select("ruta").in("ruta", lote),
    ];
    for (const q of await Promise.all(consultas)) {
      if (q.error) throw new Error("consulta_conocidas");
      for (const fila of (q.data ?? []) as Array<Record<string, string | null>>) {
        for (const v of Object.values(fila)) if (v) s.add(v);
      }
    }
  }
  return s;
}

export async function contarObjetosAjenos(
  admin: AdminEstricto,
  r: ResultadoMantenimiento,
  hasta: number,
  maxObjetos = 2000,
): Promise<void> {
  // Recorre el bucket por carpetas, con límites de profundidad, de objetos y de tiempo.
  // Estructura: {colegio}/entrantes/…, {colegio}/postulaciones/… y legados
  // {colegio}/{matricula}/{ms}_{tipo}.{ext}, donde el tipo puede contener "/" (más niveles).
  const rutas: string[] = [];
  let truncado = false;
  let fallo = false;
  const recorrer = async (prefijo: string, nivel: number): Promise<void> => {
    if (fallo || truncado) return;
    if (Date.now() > hasta || rutas.length >= maxObjetos || nivel > 5) {
      truncado = true;
      return;
    }
    const items = await listarCarpeta(admin, prefijo);
    if (!items) {
      fallo = true;
      return;
    }
    if (items.length >= 1000) truncado = true; // una página llena: puede haber más
    for (const it of items) {
      const ruta = prefijo ? `${prefijo}/${it.name}` : it.name;
      if (it.id !== null) rutas.push(ruta);
      else if (nivel === 0 && !UUID.test(it.name))
        rutas.push(ruta); // carpeta raíz fuera del circuito
      else await recorrer(ruta, nivel + 1);
      if (fallo || truncado) return;
    }
  };
  await recorrer("", 0);
  if (fallo) {
    r.errores.push("listar_bucket");
    return;
  }
  try {
    const s = await conocidas(admin, rutas);
    r.objetos_ajenos = rutas.filter((x) => !s.has(x)).length;
    r.objetos_ajenos_truncado = truncado;
  } catch {
    r.errores.push("objetos_ajenos");
  }
}

// Ejecución completa --------------------------------------------------------------------------

/** ¿Toca la tarea diaria? Sí si nunca terminó o terminó hace más de 20 horas. */
async function tocaDiario(admin: AdminEstricto): Promise<boolean> {
  const { data, error } = await admin
    .from("cron_ejecuciones")
    .select("terminada_en")
    .eq("nombre", "matriculas_diario")
    .maybeSingle();
  if (error) return false;
  const t = (data as { terminada_en?: string | null } | null)?.terminada_en;
  return !t || Date.now() - new Date(t).getTime() > 20 * 3600 * 1000;
}

export async function ejecutarMantenimiento(
  admin: AdminEstricto,
  hasta: number,
): Promise<ResultadoMantenimiento> {
  const r = resultadoVacio();
  await reconciliar(admin, r, hasta);
  await limpiar(admin, r, hasta);
  await auditarIdentidad(admin, r, hasta);

  if (Date.now() < hasta && (await tocaDiario(admin))) {
    const ejecucion = randomUUID();
    const { data: tomado } = await admin.rpc("iniciar_cron", {
      p_nombre: "matriculas_diario",
      p_ejecucion: ejecucion,
      p_ttl: "10 minutes",
    });
    if (tomado === true) {
      r.diario = true;
      try {
        await verificarContenidoMuestra(admin, r, hasta);
        await contarObjetosAjenos(admin, r, hasta);
      } finally {
        await admin.rpc("terminar_cron", {
          p_nombre: "matriculas_diario",
          p_ejecucion: ejecucion,
          p_resultado: {
            contenido_verificado: r.contenido_verificado,
            contenido_alterado: r.contenido_alterado,
            objetos_ajenos: r.objetos_ajenos,
            objetos_ajenos_truncado: r.objetos_ajenos_truncado,
          },
        });
      }
    }
  }
  return r;
}
