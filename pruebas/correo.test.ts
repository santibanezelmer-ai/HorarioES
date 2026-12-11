// Correo: envío por Resend (simulado), errores claros, lotes, registro por destinatario y estado de
// entrega. Supabase y la API de Resend se simulan en memoria: no sale ningún correo real.
import { describe, it, expect, beforeEach, mock } from "bun:test";

type Fila = Record<string, any>;
const tabla: Fila[] = [];
let seq = 0;

function consulta(nombre: string) {
  if (nombre !== "correos_envios") throw new Error(`tabla inesperada ${nombre}`);
  const filtros: ((r: Fila) => boolean)[] = [];
  let op: "select" | "insert" | "update" = "select";
  let datos: any = null;
  const q: any = {
    select: () => q,
    insert: (d: any) => ((op = "insert"), (datos = d), q),
    update: (d: any) => ((op = "update"), (datos = d), q),
    eq: (c: string, v: any) => (filtros.push((r) => r[c] === v), q),
    in: (c: string, v: any[]) => (filtros.push((r) => v.includes(r[c])), q),
    gte: (c: string, v: any) => (filtros.push((r) => r[c] >= v), q),
    order: () => q,
    limit: () => q,
    then: (ok: any, mal: any) => {
      let r: any;
      if (op === "insert") {
        const fila = { id: `e-${++seq}`, created_at: new Date().toISOString(), actualizado_at: new Date().toISOString(), ...datos };
        tabla.push(fila);
        r = { data: [fila], error: null };
      } else if (op === "update") {
        const rs = tabla.filter((x) => filtros.every((f) => f(x)));
        rs.forEach((x) => Object.assign(x, datos));
        r = { data: rs, error: null };
      } else r = { data: tabla.filter((x) => filtros.every((f) => f(x))), error: null };
      return Promise.resolve(r).then(ok, mal);
    },
  };
  return q;
}
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: consulta } }));

// --- API de Resend simulada -------------------------------------------------------------------
type Llamada = { url: string; metodo: string; cuerpo: any; cabeceras: Record<string, string> };
const llamadas: Llamada[] = [];
let respuestas: Array<(l: Llamada) => { status: number; body: any }> = [];
globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  const l: Llamada = {
    url: String(url),
    metodo: init.method ?? "GET",
    cuerpo: init.body ? JSON.parse(String(init.body)) : null,
    cabeceras: (init.headers ?? {}) as Record<string, string>,
  };
  llamadas.push(l);
  const f = respuestas.shift();
  if (!f) throw new Error("sin respuesta simulada");
  const r = f(l);
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
}) as typeof fetch;

const c = await import("../src/lib/correo.server");

beforeEach(() => {
  tabla.length = 0;
  llamadas.length = 0;
  respuestas = [];
  delete process.env.RESEND_API_KEY;
  delete process.env.CORREO_REMITENTE;
});
const conClave = () => (process.env.RESEND_API_KEY = "re_prueba_no_real");

describe("errores de Supabase Auth", () => {
  it("límite por hora y dirección no autorizada dan mensajes accionables", () => {
    expect(c.mensajeErrorAuth({ code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" })).toContain("límite de correos por hora");
    expect(c.mensajeErrorAuth({ code: "email_address_not_authorized", message: "Email address not authorized" })).toContain("SMTP propio");
    expect(c.resultadoAuth(null).estado).toBe("aceptado");
    expect(c.resultadoAuth({ code: "email_address_not_authorized" }).estado).toBe("rechazado");
  });
});

describe("sitio de los enlaces", () => {
  it("no acepta un origen ajeno", () => {
    expect(c.sitioPublico("https://www.horarioes.cloud")).toBe("https://www.horarioes.cloud");
    expect(c.sitioPublico("https://horario-abc123-operix5.vercel.app")).toBe("https://horario-abc123-operix5.vercel.app");
    expect(c.sitioPublico("https://atacante.example")).toBe("https://www.horarioes.cloud");
  });
});

describe("envío individual por Resend", () => {
  it("sin clave no informa éxito", async () => {
    const r = await c.enviarPorResend({ para: "a@ejemplo.cl", asunto: "x", html: "x", texto: "x" });
    expect(r.estado).toBe("no_configurado");
    expect(r.error).toContain("RESEND_API_KEY");
    expect(llamadas.length).toBe(0);
  });
  it("aceptado solo con identificador del proveedor", async () => {
    conClave();
    respuestas.push(() => ({ status: 200, body: { id: "msg_1" } }));
    const r = await c.enviarPorResend({ para: "a@ejemplo.cl", asunto: "Hola", html: "<p>x</p>", texto: "x" });
    expect(r).toEqual({ estado: "aceptado", error: null, proveedorId: "msg_1" });
    expect(llamadas[0].url).toBe("https://api.resend.com/emails");
    expect(llamadas[0].cuerpo.from).toBe("HorarioES <no-reply@horarioes.cloud>");
    expect(llamadas[0].cuerpo.to).toEqual(["a@ejemplo.cl"]);
  });
  it("dominio sin verificar → rechazado con instrucción", async () => {
    conClave();
    respuestas.push(() => ({ status: 403, body: { name: "validation_error", message: "The horarioes.cloud domain is not verified." } }));
    const r = await c.enviarPorResend({ para: "a@ejemplo.cl", asunto: "x", html: "x", texto: "x" });
    expect(r.estado).toBe("rechazado");
    expect(r.error).toContain("Verifica el dominio");
  });
  it("200 sin id no cuenta como enviado", async () => {
    conClave();
    respuestas.push(() => ({ status: 200, body: {} }));
    expect((await c.enviarPorResend({ para: "a@ejemplo.cl", asunto: "x", html: "x", texto: "x" })).estado).toBe("rechazado");
  });
});

describe("envío masivo", () => {
  it("150 destinatarios: 2 lotes, un resultado por persona", async () => {
    conClave();
    respuestas.push((l) => ({ status: 200, body: { data: l.cuerpo.map((_: any, k: number) => ({ id: `a${k}` })) } }));
    respuestas.push((l) => ({ status: 200, body: { data: l.cuerpo.map((_: any, k: number) => ({ id: `b${k}` })) } }));
    const correos = Array.from({ length: 150 }, (_, k) => ({ para: `d${k}@ejemplo.cl`, asunto: "x", html: "x", texto: "x" }));
    const r = await c.enviarLotePorResend(correos);
    expect(llamadas.map((l) => l.url)).toEqual(["https://api.resend.com/emails/batch", "https://api.resend.com/emails/batch"]);
    expect(llamadas[0].cuerpo.length).toBe(100);
    expect(llamadas[1].cuerpo.length).toBe(50);
    expect(r.length).toBe(150);
    expect(r.every((x) => x.estado === "aceptado")).toBe(true);
    expect(r[149].proveedorId).toBe("b49");
  });
  it("lote rechazado: todos quedan con el motivo, ninguno como enviado", async () => {
    conClave();
    respuestas.push(() => ({ status: 422, body: { message: "Invalid `to` field." } }));
    const r = await c.enviarLotePorResend([{ para: "x@y.cl", asunto: "x", html: "x", texto: "x" }, { para: "z@y.cl", asunto: "x", html: "x", texto: "x" }]);
    expect(r.map((x) => x.estado)).toEqual(["rechazado", "rechazado"]);
    expect(r[0].error).toContain("Invalid `to` field");
  });
  it("límite de Resend (429): espera y reintenta una vez", async () => {
    conClave();
    respuestas.push(() => ({ status: 429, body: { message: "Too many requests" } }));
    respuestas.push(() => ({ status: 200, body: { data: [{ id: "ok1" }] } }));
    const r = await c.enviarLotePorResend([{ para: "x@y.cl", asunto: "x", html: "x", texto: "x" }]);
    expect(llamadas.length).toBe(2);
    expect(r[0]).toEqual({ estado: "aceptado", error: null, proveedorId: "ok1" });
  });
});

describe("invitaciones con registro por destinatario", () => {
  it("registra cada destinatario con su estado real y el enlace correcto", async () => {
    conClave();
    respuestas.push(() => ({ status: 200, body: { data: [{ id: "m1" }, {}] } }));
    const r = await c.enviarCorreosInvitacion({
      colegioId: "c1",
      colegioNombre: "Colegio Nuevo Porvenir",
      invitaciones: [
        { email: "ana@ejemplo.cl", rol: "docente", token: "tok-ana-123456" },
        { email: "luis@ejemplo.cl", rol: "utp", token: "tok-luis-123456" },
      ],
      origen: "https://www.horarioes.cloud",
      creadoPor: "u-admin",
    });
    expect(r.map((x) => x.estado)).toEqual(["aceptado", "rechazado"]);
    expect(llamadas[0].cuerpo[0].text).toContain("https://www.horarioes.cloud/invitacion/tok-ana-123456");
    expect(llamadas[0].cuerpo[1].subject).toBe("Invitación a Colegio Nuevo Porvenir en HorarioES");
    expect(tabla.map((f) => [f.destinatario, f.estado, f.proveedor, f.proveedor_id, f.tipo])).toEqual([
      ["ana@ejemplo.cl", "aceptado", "resend", "m1", "invitacion"],
      ["luis@ejemplo.cl", "rechazado", "resend", null, "invitacion"],
    ]);
  });
  it("sin proveedor: se registra como no enviado", async () => {
    await c.enviarCorreosInvitacion({ colegioId: "c1", colegioNombre: "X", invitaciones: [{ email: "a@b.cl", rol: "docente", token: "t-123456789" }] });
    expect(tabla[0].estado).toBe("no_configurado");
    expect(tabla[0].proveedor).toBe("ninguno");
  });
  it("el nombre del colegio se escapa en el HTML", () => {
    const m = c.correoInvitacion("<b>Colegio</b>", "docente", "https://www.horarioes.cloud/invitacion/t");
    expect(m.html).toContain("&lt;b&gt;Colegio&lt;/b&gt;");
    expect(m.html).not.toContain("<b><b>");
  });
});

describe("estado de entrega desde Resend", () => {
  it("entregado, rebotado y correo de Supabase Auth encontrado por destinatario y hora", async () => {
    conClave();
    const ahora = new Date().toISOString();
    tabla.push(
      { id: "r1", colegio_id: "c1", proveedor: "resend", proveedor_id: "m1", destinatario: "a@x.cl", estado: "aceptado", created_at: ahora },
      { id: "r2", colegio_id: "c1", proveedor: "resend", proveedor_id: "m2", destinatario: "b@x.cl", estado: "aceptado", created_at: ahora },
      { id: "r3", colegio_id: "c1", proveedor: "supabase_auth", proveedor_id: null, destinatario: "c@x.cl", estado: "aceptado", created_at: ahora },
      { id: "r4", colegio_id: "c1", proveedor: "resend", proveedor_id: null, destinatario: "d@x.cl", estado: "rechazado", created_at: ahora },
    );
    respuestas.push(() => ({ status: 200, body: { data: [{ id: "auth-9", to: ["c@x.cl"], created_at: ahora, last_event: "delivered" }] } }));
    respuestas.push(() => ({ status: 200, body: { id: "m1", last_event: "delivered" } }));
    respuestas.push(() => ({ status: 200, body: { id: "m2", last_event: "bounced" } }));
    const r = await c.actualizarEntregas("c1");
    expect(r).toEqual({ revisados: 3, actualizados: 3, error: null });
    const por = Object.fromEntries(tabla.map((f) => [f.id, f]));
    expect(por.r1.estado).toBe("entregado");
    expect(por.r2.estado).toBe("rebotado");
    expect(por.r2.error).toContain("rebote");
    expect(por.r3.estado).toBe("entregado");
    expect(por.r3.proveedor_id).toBe("auth-9");
    expect(por.r4.estado).toBe("rechazado");
  });
  it("clave inválida al consultar: informa el error, no cambia estados", async () => {
    conClave();
    tabla.push({ id: "r1", colegio_id: "c1", proveedor: "resend", proveedor_id: "m1", destinatario: "a@x.cl", estado: "aceptado", created_at: new Date().toISOString() });
    respuestas.push(() => ({ status: 401, body: { message: "API key is invalid" } }));
    const r = await c.actualizarEntregas("c1");
    expect(r.error).toContain("clave API");
    expect(tabla[0].estado).toBe("aceptado");
  });
});
