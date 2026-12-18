// Envío de correos de HorarioES y seguimiento por destinatario (tabla correos_envios).
//
// Hay dos vías de envío:
//  - Supabase Auth (confirmación de cuenta, reenvío de activación, recuperación de clave). Supabase
//    usa su SMTP: el de prueba integrado solo entrega al equipo del proyecto y unos pocos correos
//    por hora; con SMTP propio (Resend) entrega a cualquier dirección.
//  - Resend por API (invitaciones de docentes y funcionarios), con RESEND_API_KEY en el servidor.
//
// Cada envío queda registrado con su estado real: nunca se informa «enviado» si el proveedor lo
// rechazó o si no hay proveedor configurado. Resend permite consultar después si se entregó.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const RESEND_API = "https://api.resend.com";
const SITIO_POR_DEFECTO = "https://www.horarioes.cloud";

export type TipoCorreo =
  | "invitacion"
  | "confirmacion_cuenta"
  | "reenvio_activacion"
  | "activacion_apoderado"
  | "recuperacion_clave";

export type EstadoCorreo =
  | "no_configurado"
  | "rechazado"
  | "aceptado"
  | "enviado"
  | "entregado"
  | "demorado"
  | "rebotado"
  | "queja";

export interface ResultadoEnvio {
  estado: EstadoCorreo;
  /** Mensaje claro para administración cuando el correo no salió. */
  error: string | null;
  proveedorId: string | null;
}

/** Sitio público (para los enlaces de los correos). No se confía en el origen que envía el navegador. */
export function sitioPublico(origen?: string | null): string {
  const o = (origen ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\/(www\.)?horarioes\.cloud$/.test(o)) return o;
  if (/^https:\/\/horario[a-z0-9-]*\.vercel\.app$/.test(o)) return o;
  if (/^http:\/\/localhost(:\d+)?$/.test(o)) return o;
  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const vercelUrl = (process.env.VERCEL_URL ?? "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (vercelProd && o === `https://${vercelProd}`) return o;
  if (vercelUrl && o === `https://${vercelUrl}`) return o;
  const env = (process.env.SITIO_URL ?? "").trim().replace(/\/+$/, "");
  if (env && o === env) return o;
  return env || (vercelProd ? `https://${vercelProd}` : SITIO_POR_DEFECTO);
}

export function resendConfigurado(): boolean {
  return !!process.env.RESEND_API_KEY?.trim();
}

/** Remitente de los correos enviados por API (dominio verificado en Resend). */
export function remitente(): string {
  return process.env.CORREO_REMITENTE?.trim() || "HorarioES <no-reply@horarioes.cloud>";
}

const MENSAJE_SIN_PROVEEDOR =
  "El envío de correos no está configurado (falta RESEND_API_KEY en Vercel). Comparte el enlace manualmente.";

/** Traduce los errores de Supabase Auth al envío de correos en un mensaje accionable. */
export function mensajeErrorAuth(error: { code?: string; status?: number; message?: string } | null | undefined): string {
  if (!error) return "Error desconocido al enviar el correo.";
  const code = error.code ?? "";
  const msg = error.message ?? "";
  if (code === "over_email_send_rate_limit" || error.status === 429 || /rate limit/i.test(msg)) {
    return "Supabase alcanzó su límite de correos por hora. Se resuelve configurando SMTP propio (Resend) y subiendo el límite en Authentication › Rate Limits.";
  }
  if (code === "email_address_not_authorized" || /not authorized/i.test(msg)) {
    return "Supabase rechazó la dirección: su servidor de correo de prueba solo entrega al equipo del proyecto. Falta configurar SMTP propio (Resend) en Authentication › Emails › SMTP.";
  }
  if (code === "email_address_invalid" || /invalid/i.test(msg)) {
    return "El proveedor rechazó la dirección de correo por no ser válida.";
  }
  if (/smtp|sending|send email|error sending/i.test(msg)) {
    return `El servidor SMTP rechazó el envío: ${msg}`;
  }
  return msg || "Error al enviar el correo.";
}

interface Registro {
  colegioId: string | null;
  tipo: TipoCorreo;
  destinatario: string;
  proveedor: "resend" | "supabase_auth" | "ninguno";
  resultado: ResultadoEnvio;
  referencia?: string | null;
  creadoPor?: string | null;
}

/** Guarda el resultado del envío. Nunca interrumpe el flujo principal si el registro falla. */
export async function registrarEnvio(r: Registro): Promise<void> {
  try {
    const { error } = await db.from("correos_envios").insert({
      colegio_id: r.colegioId,
      tipo: r.tipo,
      destinatario: r.destinatario.trim().toLowerCase().slice(0, 320),
      proveedor: r.proveedor,
      proveedor_id: r.resultado.proveedorId,
      estado: r.resultado.estado,
      error: r.resultado.error?.slice(0, 1000) ?? null,
      referencia: r.referencia ?? null,
      creado_por: r.creadoPor ?? null,
    });
    if (error) console.warn("correos_envios: no se pudo registrar", error.message);
  } catch (e) {
    console.warn("correos_envios: no se pudo registrar", e instanceof Error ? e.message : e);
  }
}

/** Resultado de un envío hecho por Supabase Auth (que no da identificador de entrega). */
export function resultadoAuth(error: { code?: string; status?: number; message?: string } | null | undefined): ResultadoEnvio {
  return error
    ? { estado: "rechazado", error: mensajeErrorAuth(error), proveedorId: null }
    : { estado: "aceptado", error: null, proveedorId: null };
}

async function conLimite(url: string, init: RequestInit, ms = 15_000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function cabecerasResend(): Record<string, string> {
  return {
    Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim() ?? ""}`,
    "Content-Type": "application/json",
  };
}

function mensajeErrorResend(status: number, cuerpo: { message?: string; name?: string } | null): string {
  const m = cuerpo?.message ?? "";
  if (status === 401 || status === 403) {
    if (/domain/i.test(m)) return `Resend rechazó el remitente: ${m} Verifica el dominio en Resend (registros DNS).`;
    return "Resend rechazó la clave API (RESEND_API_KEY inválida o sin permiso de envío).";
  }
  if (status === 422) return `Resend rechazó el correo: ${m || "datos no válidos"}`;
  if (status === 429) return "Resend alcanzó su límite de envíos. Reintenta en unos minutos.";
  return `Resend respondió ${status}${m ? `: ${m}` : ""}`;
}

/** Envía un correo por la API de Resend. No lanza: devuelve el estado real del envío. */
export async function enviarPorResend(c: {
  para: string;
  asunto: string;
  html: string;
  texto: string;
  idempotencia?: string;
}): Promise<ResultadoEnvio> {
  if (!resendConfigurado()) return { estado: "no_configurado", error: MENSAJE_SIN_PROVEEDOR, proveedorId: null };
  try {
    const r = await conLimite(`${RESEND_API}/emails`, {
      method: "POST",
      headers: { ...cabecerasResend(), ...(c.idempotencia ? { "Idempotency-Key": c.idempotencia } : {}) },
      body: JSON.stringify({ from: remitente(), to: [c.para], subject: c.asunto, html: c.html, text: c.texto }),
    });
    const cuerpo = (await r.json().catch(() => null)) as { id?: string; message?: string } | null;
    if (!r.ok || !cuerpo?.id) {
      return { estado: "rechazado", error: mensajeErrorResend(r.status, cuerpo), proveedorId: null };
    }
    return { estado: "aceptado", error: null, proveedorId: cuerpo.id };
  } catch (e) {
    const abortado = e instanceof Error && e.name === "AbortError";
    return {
      estado: "rechazado",
      error: abortado ? "Resend no respondió a tiempo. Reintenta." : `No se pudo conectar con Resend: ${e instanceof Error ? e.message : e}`,
      proveedorId: null,
    };
  }
}

/** Estado que corresponde al último evento informado por Resend. */
export function estadoDesdeEvento(evento: string | null | undefined): EstadoCorreo | null {
  switch (evento) {
    case "delivered":
    case "opened":
    case "clicked":
      return "entregado";
    case "bounced":
    case "failed":
    case "canceled":
      return "rebotado";
    case "complained":
      return "queja";
    case "delivery_delayed":
      return "demorado";
    case "sent":
      return "enviado";
    case "queued":
    case "scheduled":
      return "aceptado";
    default:
      return null;
  }
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const NOMBRE_ROL: Record<string, string> = {
  admin: "Administrador",
  utp: "UTP",
  editor: "Editor",
  viewer: "Lector",
  docente: "Docente",
};

/** Correo de recuperación de contraseña (enlace directo con token_hash, resistente a escáneres de correo). */
export function correoRecuperacionClave(enlace: string) {
  const asunto = "Restablecer contraseña — HorarioES";
  const texto =
    `Recibimos una solicitud para restablecer la contraseña de tu cuenta en HorarioES.\n\n` +
    `Para crear una nueva contraseña, abre este enlace:\n${enlace}\n\n` +
    `Este enlace es de un solo uso y tiene vigencia limitada.\n` +
    `Si no solicitaste este cambio, puedes ignorar este correo con seguridad.`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#0f172a;line-height:1.55;max-width:560px">` +
    `<p>Recibimos una solicitud para restablecer la contraseña de tu cuenta en <b>HorarioES</b>.</p>` +
    `<p>Haz clic en el siguiente botón para crear una nueva contraseña:</p>` +
    `<p style="margin:20px 0"><a href="${esc(enlace)}" style="display:inline-block;background:#0f4c5c;color:#ffffff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Restablecer contraseña</a></p>` +
    `<p style="font-size:13px;color:#475569">O copia y pega esta dirección en tu navegador:<br><span style="word-break:break-all">${esc(enlace)}</span></p>` +
    `<p style="font-size:12px;color:#64748b">Este enlace es de un solo uso y tiene vigencia limitada. Si no solicitaste este cambio, puedes ignorar este correo.</p></div>`;
  return { asunto, texto, html };
}

/** Correo de invitación (sobrio, sin publicidad, un solo enlace). */
export function correoInvitacion(colegio: string, rol: string, enlace: string) {
  const r = NOMBRE_ROL[rol] ?? rol;
  const asunto = `Invitación a ${colegio} en HorarioES`;
  const texto =
    `Te invitaron a ${colegio} en HorarioES con el rol ${r}.\n\n` +
    `Para crear tu cuenta o vincular la que ya tienes, abre este enlace:\n${enlace}\n\n` +
    `Si no esperabas esta invitación, ignora este correo.`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#1f2937;line-height:1.5">` +
    `<p>Te invitaron a <b>${esc(colegio)}</b> en HorarioES con el rol <b>${esc(r)}</b>.</p>` +
    `<p>Para crear tu cuenta o vincular la que ya tienes, abre este enlace:</p>` +
    `<p><a href="${esc(enlace)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Aceptar invitación</a></p>` +
    `<p style="font-size:13px;color:#6b7280">O copia esta dirección en tu navegador:<br>${esc(enlace)}</p>` +
    `<p style="font-size:13px;color:#6b7280">Si no esperabas esta invitación, ignora este correo.</p></div>`;
  return { asunto, texto, html };
}

/**
 * Envía varios correos con el endpoint de lotes de Resend (hasta 100 por llamada; la API admite 2
 * solicitudes por segundo, así un envío masivo no se corta). Devuelve un resultado por destinatario,
 * en el mismo orden. Si Resend rechaza el lote completo, todos quedan como rechazados con el motivo.
 */
export async function enviarLotePorResend(
  correos: Array<{ para: string; asunto: string; html: string; texto: string }>,
): Promise<ResultadoEnvio[]> {
  if (!resendConfigurado()) {
    return correos.map(() => ({ estado: "no_configurado" as const, error: MENSAJE_SIN_PROVEEDOR, proveedorId: null }));
  }
  const salida: ResultadoEnvio[] = [];
  for (let i = 0; i < correos.length; i += 100) {
    const lote = correos.slice(i, i + 100);
    const cuerpo = JSON.stringify(
      lote.map((c) => ({ from: remitente(), to: [c.para], subject: c.asunto, html: c.html, text: c.texto })),
    );
    let resultado: ResultadoEnvio[] | null = null;
    for (let intento = 0; intento < 2 && !resultado; intento++) {
      try {
        const r = await conLimite(`${RESEND_API}/emails/batch`, { method: "POST", headers: cabecerasResend(), body: cuerpo }, 25_000);
        const j = (await r.json().catch(() => null)) as { data?: Array<{ id?: string }>; message?: string } | null;
        if (r.status === 429 && intento === 0) {
          await new Promise((ok) => setTimeout(ok, 1100));
          continue;
        }
        if (!r.ok || !Array.isArray(j?.data)) {
          const e = mensajeErrorResend(r.status, j);
          resultado = lote.map(() => ({ estado: "rechazado" as const, error: e, proveedorId: null }));
        } else {
          resultado = lote.map((_, k) => {
            const id = j!.data![k]?.id;
            return id
              ? { estado: "aceptado" as const, error: null, proveedorId: id }
              : { estado: "rechazado" as const, error: "Resend no confirmó este destinatario.", proveedorId: null };
          });
        }
      } catch (e) {
        const abortado = e instanceof Error && e.name === "AbortError";
        const m = abortado ? "Resend no respondió a tiempo. Reintenta." : `No se pudo conectar con Resend: ${e instanceof Error ? e.message : e}`;
        resultado = lote.map(() => ({ estado: "rechazado" as const, error: m, proveedorId: null }));
      }
    }
    salida.push(...(resultado ?? lote.map(() => ({ estado: "rechazado" as const, error: "Resend alcanzó su límite de envíos. Reintenta en unos minutos.", proveedorId: null }))));
    if (i + 100 < correos.length) await new Promise((ok) => setTimeout(ok, 600));
  }
  return salida;
}

/** Envía las invitaciones indicadas (ya creadas en la tabla invitaciones) y registra cada destinatario. */
export async function enviarCorreosInvitacion(p: {
  colegioId: string;
  colegioNombre: string;
  invitaciones: Array<{ email: string; rol: string; token: string }>;
  origen?: string | null;
  creadoPor?: string | null;
}): Promise<ResultadoEnvio[]> {
  const sitio = sitioPublico(p.origen);
  const correos = p.invitaciones.map((i) => {
    const c = correoInvitacion(p.colegioNombre, i.rol, `${sitio}/invitacion/${i.token}`);
    return { para: i.email, asunto: c.asunto, html: c.html, texto: c.texto };
  });
  const resultados = await enviarLotePorResend(correos);
  const proveedor = resendConfigurado() ? "resend" : "ninguno";
  await Promise.all(
    p.invitaciones.map((i, k) =>
      registrarEnvio({
        colegioId: p.colegioId,
        tipo: "invitacion",
        destinatario: i.email,
        proveedor,
        resultado: resultados[k],
        referencia: `invitacion:${i.token.slice(0, 8)}`,
        creadoPor: p.creadoPor,
      }),
    ),
  );
  return resultados;
}

/** Envía una invitación ya creada (tabla invitaciones) y registra el resultado. */
export async function enviarCorreoInvitacion(p: {
  colegioId: string;
  colegioNombre: string;
  email: string;
  rol: string;
  token: string;
  origen?: string | null;
  creadoPor?: string | null;
}): Promise<ResultadoEnvio> {
  const enlace = `${sitioPublico(p.origen)}/invitacion/${p.token}`;
  const c = correoInvitacion(p.colegioNombre, p.rol, enlace);
  // La clave de idempotencia evita duplicados si el administrador pulsa dos veces seguidas.
  const resultado = await enviarPorResend({
    para: p.email,
    asunto: c.asunto,
    html: c.html,
    texto: c.texto,
    idempotencia: `inv-${p.token}-${new Date().toISOString().slice(0, 16)}`,
  });
  await registrarEnvio({
    colegioId: p.colegioId,
    tipo: "invitacion",
    destinatario: p.email,
    proveedor: resendConfigurado() ? "resend" : "ninguno",
    resultado,
    referencia: `invitacion:${p.token.slice(0, 8)}`,
    creadoPor: p.creadoPor,
  });
  return resultado;
}

export interface FilaEnvio {
  id: string;
  tipo: TipoCorreo;
  destinatario: string;
  proveedor: string;
  proveedor_id: string | null;
  estado: EstadoCorreo;
  error: string | null;
  created_at: string;
  actualizado_at: string;
}

const PENDIENTES: EstadoCorreo[] = ["aceptado", "enviado", "demorado"];

/**
 * Consulta en Resend el estado de entrega de los envíos pendientes del colegio. Los correos de
 * Supabase Auth no traen identificador: si Supabase usa Resend como SMTP, se buscan en la lista de
 * correos de Resend por destinatario y hora (±10 minutos).
 */
export async function actualizarEntregas(colegioId: string): Promise<{ revisados: number; actualizados: number; error: string | null }> {
  if (!resendConfigurado()) return { revisados: 0, actualizados: 0, error: MENSAJE_SIN_PROVEEDOR };
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await db
    .from("correos_envios")
    .select("id, proveedor, proveedor_id, destinatario, estado, created_at")
    .eq("colegio_id", colegioId)
    .in("estado", PENDIENTES)
    .gte("created_at", desde)
    .limit(100);
  if (error) return { revisados: 0, actualizados: 0, error: "No se pudo leer el registro de correos." };
  const filas = (data ?? []) as Array<Pick<FilaEnvio, "id" | "proveedor" | "proveedor_id" | "destinatario" | "estado" | "created_at">>;
  let actualizados = 0;
  let falla: string | null = null;

  // Lista reciente de Resend (incluye lo que Supabase Auth envía por SMTP a través de Resend).
  let lista: Array<{ id: string; to: string[] | string; created_at: string; last_event?: string }> | null = null;
  const sinId = filas.filter((f) => !f.proveedor_id);
  if (sinId.length) {
    try {
      const r = await conLimite(`${RESEND_API}/emails?limit=100`, { headers: cabecerasResend() });
      if (r.ok) lista = ((await r.json()) as { data?: typeof lista }).data ?? [];
      else falla = mensajeErrorResend(r.status, (await r.json().catch(() => null)) as { message?: string } | null);
    } catch (e) {
      falla = `No se pudo consultar Resend: ${e instanceof Error ? e.message : e}`;
    }
  }

  for (const f of filas) {
    let evento: string | null = null;
    let id = f.proveedor_id;
    if (id) {
      try {
        const r = await conLimite(`${RESEND_API}/emails/${encodeURIComponent(id)}`, { headers: cabecerasResend() });
        if (!r.ok) {
          falla = mensajeErrorResend(r.status, (await r.json().catch(() => null)) as { message?: string } | null);
          continue;
        }
        evento = ((await r.json()) as { last_event?: string }).last_event ?? null;
      } catch (e) {
        falla = `No se pudo consultar Resend: ${e instanceof Error ? e.message : e}`;
        continue;
      }
    } else if (lista) {
      const t = new Date(f.created_at).getTime();
      const hit = lista.find((m) => {
        const to = (Array.isArray(m.to) ? m.to : [m.to]).map((x) => x.toLowerCase());
        return to.includes(f.destinatario) && Math.abs(new Date(m.created_at).getTime() - t) < 10 * 60_000;
      });
      if (!hit) continue;
      evento = hit.last_event ?? null;
      id = hit.id;
    } else continue;
    const nuevo = estadoDesdeEvento(evento);
    if (!nuevo || (nuevo === f.estado && id === f.proveedor_id)) continue;
    const { error: e2 } = await db
      .from("correos_envios")
      .update({
        estado: nuevo,
        proveedor_id: id,
        error: nuevo === "rebotado" ? "El servidor del destinatario rechazó el correo (rebote). Revisa la dirección." : nuevo === "queja" ? "El destinatario lo marcó como spam." : null,
        actualizado_at: new Date().toISOString(),
      })
      .eq("id", f.id);
    if (!e2) actualizados++;
  }
  return { revisados: filas.length, actualizados, error: falla };
}

export async function listarEnvios(colegioId: string): Promise<FilaEnvio[]> {
  const { data, error } = await db
    .from("correos_envios")
    .select("id, tipo, destinatario, proveedor, proveedor_id, estado, error, created_at, actualizado_at")
    .eq("colegio_id", colegioId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("No se pudo leer el registro de correos.");
  return (data ?? []) as FilaEnvio[];
}
