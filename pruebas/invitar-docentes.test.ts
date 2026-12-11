// «Invitar docentes»: enlace exclusivo del colegio, con vencimiento, revocable, sin duplicar
// usuarios ni membresías. Supabase se simula en memoria.
import { describe, it, expect, beforeEach, mock } from "bun:test";

type Fila = Record<string, any>;
const db: Record<string, Fila[]> = {};
const usuarios: Record<string, { id: string; email: string; email_confirmed_at: string | null }> = {};
const tokens: Record<string, string> = {}; // accessToken -> uid
const correos: { email: string; redirect?: string }[] = [];
// Error que devuelve Supabase Auth al enviar (null = acepta el correo).
let errorCorreo: { code: string; status: number; message: string } | null = null;
let seq = 0;

function reset() {
  for (const k of Object.keys(db)) delete db[k];
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  for (const k of Object.keys(tokens)) delete tokens[k];
  correos.length = 0;
  errorCorreo = null;
  Object.assign(db, {
    colegios: [
      { id: "c-porvenir", nombre: "Colegio Nuevo Porvenir", slug: "porvenir", logo_url: null, activo: true },
      { id: "c-otro", nombre: "Otro", slug: "otro", logo_url: null, activo: true },
    ],
    user_roles: [
      { user_id: "u-admin", colegio_id: "c-porvenir", role: "admin" },
      { user_id: "u-docente-otro", colegio_id: "c-otro", role: "admin" },
    ],
    profiles: [] as Fila[],
    docentes: [
      { id: "d1", colegio_id: "c-porvenir", nombre: "Ana Soto", user_id: null, invited_email: null, ficha: { rut: "12.345.678-5", email: "" } },
      { id: "d2", colegio_id: "c-porvenir", nombre: "Pedro Pérez", user_id: null, invited_email: null, ficha: {} },
    ],
    invitaciones_enlace: [] as Fila[],
    solicitudes_docente: [] as Fila[],
    correos_envios: [] as Fila[],
  });
  usuario("u-admin", "admin@ejemplo.cl", true);
  usuario("u-docente-otro", "otro@ejemplo.cl", true);
}
function usuario(id: string, email: string, confirmado: boolean) {
  usuarios[id] = { id, email, email_confirmed_at: confirmado ? "2026-01-01T00:00:00Z" : null };
  tokens[`tok-${id}`] = id;
  db.profiles?.push({ user_id: id, email, display_name: email.split("@")[0], colegio_id: null });
}

function consulta(tabla: string) {
  const filtros: ((r: Fila) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "upsert" = "select";
  let datos: any = null;
  let opciones: any = {};
  let conteo = false;
  let conSelect = false;
  let conColegio = false; // select con el colegio embebido: `colegios(...)`
  const filas = () => (db[tabla] ??= []).filter((r) => filtros.every((f) => f(r)));
  const ejecutar = () => {
    if (op === "insert") {
      const r = { id: `id-${++seq}`, created_at: new Date().toISOString(), usos: 0, ultimo_uso_at: null, revoked_at: null, ...datos };
      if (tabla === "invitaciones_enlace" && db[tabla].some((x) => x.token === r.token)) return { data: null, error: { message: "dup" } };
      if (tabla === "solicitudes_docente") {
        r.estado ??= "pendiente";
        if (db[tabla].some((x) => x.estado === "pendiente" && x.colegio_id === r.colegio_id && x.user_id === r.user_id)) {
          return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        }
      }
      db[tabla].push(r);
      return { data: [r], error: null };
    }
    if (op === "upsert") {
      const claves: string[] = opciones.onConflict.split(",");
      const existe = (db[tabla] ??= []).find((x) => claves.every((k) => x[k] === datos[k]));
      if (existe) return { data: [], error: null };
      const r = { id: `id-${++seq}`, created_at: new Date().toISOString(), ...datos };
      db[tabla].push(r);
      return { data: [r], error: null };
    }
    if (op === "update") {
      const rs = filas();
      rs.forEach((r) => Object.assign(r, datos));
      return { data: rs, error: null };
    }
    const rs = filas();
    const salida = conColegio ? rs.map((r) => ({ ...r, colegios: db.colegios.find((c) => c.id === r.colegio_id) ?? null })) : rs;
    return { data: salida, error: null, count: rs.length };
  };
  const q: any = {
    select: (c?: string, o?: any) => {
      conSelect = true;
      if (c?.includes("colegios(")) conColegio = true;
      if (o?.head) conteo = true;
      return q;
    },
    eq: (c: string, v: any) => (filtros.push((r) => r[c] === v), q),
    is: (c: string, v: any) => (filtros.push((r) => (r[c] ?? null) === v), q),
    in: (c: string, v: any[]) => (filtros.push((r) => v.includes(r[c])), q),
    ilike: (c: string, v: string) => (filtros.push((r) => String(r[c] ?? "").toLowerCase() === v.toLowerCase()), q),
    filter: (c: string, _op: string, v: string) => (filtros.push((r) => String(r.ficha?.email ?? "").toLowerCase() === v.toLowerCase() && c === "ficha->>email"), q),
    order: () => q,
    limit: () => q,
    insert: (d: any) => ((op = "insert"), (datos = d), q),
    update: (d: any) => ((op = "update"), (datos = d), q),
    upsert: (d: any, o: any) => ((op = "upsert"), (datos = d), (opciones = o), q),
    maybeSingle: async () => {
      const r = ejecutar();
      return { data: (r.data as Fila[])[0] ?? null, error: r.error };
    },
    single: async () => {
      const r = ejecutar();
      return { data: (r.data as Fila[] | null)?.[0] ?? null, error: r.error };
    },
    then: (ok: any, mal: any) => {
      const r = ejecutar();
      const salida = conteo ? { count: r.count, error: null } : conSelect || op === "select" ? r : { error: r.error };
      return Promise.resolve(salida).then(ok, mal);
    },
  };
  return q;
}

const admin = {
  from: consulta,
  auth: {
    admin: {
      getUserById: async (id: string) => ({ data: { user: usuarios[id] ?? null }, error: usuarios[id] ? null : { message: "no" } }),
      createUser: async (a: { email: string; email_confirm: boolean; user_metadata?: any }) => {
        if (Object.values(usuarios).some((u) => u.email === a.email.trim().toLowerCase())) {
          return { data: { user: null }, error: { code: "email_exists", status: 422, message: "A user with this email address has already been registered" } };
        }
        const id = `u-${++seq}`;
        usuarios[id] = { id, email: a.email, email_confirmed_at: a.email_confirm ? "now" : null, user_metadata: a.user_metadata } as any;
        tokens[`tok-${id}`] = id;
        return { data: { user: usuarios[id] }, error: null };
      },
    },
    resend: async (a: { email: string; options?: { emailRedirectTo?: string } }) => {
      if (errorCorreo) return { error: errorCorreo };
      correos.push({ email: a.email, redirect: a.options?.emailRedirectTo });
      return { error: null };
    },
  },
};

mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: admin }));
mock.module("@/lib/docentes.server", () => ({
  findUserByEmail: async (e: string) => Object.values(usuarios).find((u) => u.email === e.trim().toLowerCase())?.id ?? null,
}));
mock.module("@/lib/tenant.server", () => ({
  uidFromToken: async (t: string) => {
    if (!tokens[t]) throw new Error("No autenticado");
    return tokens[t];
  },
  requireAdminOf: async (uid: string, colegioId: string) => {
    if (!db.user_roles.some((r) => r.user_id === uid && r.colegio_id === colegioId && r.role === "admin")) {
      throw new Error("Solo admin del colegio puede ejecutar esto");
    }
  },
}));

const srv = await import("../src/lib/invitacion-docentes.server.ts");
const shared = await import("../src/lib/invitacion-docentes.shared.ts");

const ORIGEN = "https://horarioes.cloud";
const crear = (dias = 7) => srv.crearEnlaceDocentesImpl("tok-u-admin", "c-porvenir", dias);
const rolesDe = (uid: string) => db.user_roles.filter((r) => r.user_id === uid);

describe("reglas del enlace", () => {
  it("token de 256 bits, único y con formato estricto", () => {
    const a = shared.generarTokenEnlace();
    const b = shared.generarTokenEnlace();
    expect(a).toMatch(shared.TOKEN_ENLACE_RE);
    expect(a).not.toBe(b);
  });
  it("estado: vigente, vencido, revocado", () => {
    const ahora = new Date("2026-12-11T12:00:00Z");
    expect(shared.estadoEnlace({ expires_at: "2026-12-12T00:00:00Z", revoked_at: null }, ahora)).toBe("vigente");
    expect(shared.estadoEnlace({ expires_at: "2026-12-11T11:59:59Z", revoked_at: null }, ahora)).toBe("vencido");
    expect(shared.estadoEnlace({ expires_at: "2026-12-12T00:00:00Z", revoked_at: "x" }, ahora)).toBe("revocado");
  });
  it("vigencia solo entre las opciones permitidas", () => {
    expect(() => shared.vencimientoEnlace(365)).toThrow();
    const v = shared.vencimientoEnlace(7, new Date("2026-12-11T00:00:00Z"));
    expect(v).toBe("2026-12-18T00:00:00.000Z");
  });
  it("mensaje para compartir con el nombre del colegio y la URL", () => {
    const url = shared.urlEnlaceDocentes("https://horarioes.cloud/", "a".repeat(64));
    expect(url).toBe(`https://horarioes.cloud/unirse/${"a".repeat(64)}`);
    expect(shared.mensajeCompartir("Colegio Nuevo Porvenir", url, "2026-12-18T00:00:00Z")).toContain(url);
  });
});

describe("administración", () => {
  beforeEach(reset);
  it("solo un administrador del colegio crea, lista y revoca enlaces", async () => {
    await expect(srv.crearEnlaceDocentesImpl("tok-u-docente-otro", "c-porvenir", 7)).rejects.toThrow();
    const e = await crear();
    expect(e.token).toMatch(shared.TOKEN_ENLACE_RE);
    expect(db.invitaciones_enlace[0].role).toBe("docente");
    const lista = await srv.listarEnlacesDocentesImpl("tok-u-admin", "c-porvenir");
    expect(lista[0].estado).toBe("vigente");
    await expect(srv.listarEnlacesDocentesImpl("tok-u-docente-otro", "c-porvenir")).rejects.toThrow();
    await expect(srv.revocarEnlaceDocentesImpl("tok-u-docente-otro", e.id)).rejects.toThrow();
    await srv.revocarEnlaceDocentesImpl("tok-u-admin", e.id);
    expect((await srv.verEnlaceDocentesImpl(e.token)).estado).toBe("revocado");
  });
});

describe("página del enlace", () => {
  beforeEach(reset);
  it("muestra el colegio solo si el enlace está vigente", async () => {
    const e = await crear();
    const v = await srv.verEnlaceDocentesImpl(e.token);
    expect(v.estado).toBe("vigente");
    expect(v.colegio?.slug).toBe("porvenir");
    expect((await srv.verEnlaceDocentesImpl("x".repeat(64))).estado).toBe("invalido");
    expect((await srv.verEnlaceDocentesImpl("f".repeat(64))).estado).toBe("invalido");
    db.invitaciones_enlace[0].expires_at = "2020-01-01T00:00:00Z";
    expect(await srv.verEnlaceDocentesImpl(e.token)).toEqual({ estado: "vencido" });
  });
  it("colegio desactivado: el enlace deja de servir", async () => {
    const e = await crear();
    db.colegios[0].activo = false;
    expect((await srv.verEnlaceDocentesImpl(e.token)).estado).toBe("invalido");
  });

  it("registro con nombre, RUN, correo y contraseña: cuenta sin confirmar y sin rol", async () => {
    const e = await crear();
    await expect(
      srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "Ana Soto", run: "12.345.678-9", email: "ana@ejemplo.cl", password: "clave-segura", origen: ORIGEN }),
    ).rejects.toThrow(/RUN/);
    const r = await srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "Ana Soto", run: "123456785", email: "Ana@Ejemplo.cl", password: "clave-segura", origen: ORIGEN });
    expect(r.estado).toBe("activacion_enviada");
    const nuevo = Object.values(usuarios).find((u) => u.email === "ana@ejemplo.cl")! as any;
    expect(nuevo.email_confirmed_at).toBeNull();
    expect(nuevo.user_metadata).toEqual({ full_name: "Ana Soto", run: "12.345.678-5" });
    expect(correos[0]).toEqual({ email: "ana@ejemplo.cl", redirect: `${ORIGEN}/unirse/${e.token}` });
    expect(rolesDe(nuevo.id)).toHaveLength(0);
    // Sin verificar el correo no puede solicitar
    await expect(
      srv.solicitarIncorporacionImpl({ token: e.token, accessToken: `tok-${nuevo.id}`, nombre: "Ana Soto", run: "12.345.678-5" }),
    ).rejects.toThrow(/confirma tu correo/);
    expect(db.solicitudes_docente).toHaveLength(0);
    const yo = await srv.miSolicitudDocenteImpl(e.token, `tok-${nuevo.id}`);
    expect(yo).toMatchObject({ verificado: false, miembro: false, solicitud: null, sugerido: { nombre: "Ana Soto", run: "12.345.678-5" } });
  });
  it("correo rechazado por Supabase: no se informa como enviado y queda registrado con el motivo", async () => {
    const e = await crear();
    errorCorreo = { code: "email_address_not_authorized", status: 400, message: "Email address not authorized" };
    const r = await srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "Ana Soto", run: "123456785", email: "ana@ejemplo.cl", password: "clave-segura", origen: ORIGEN });
    expect(r.estado).toBe("correo_no_enviado");
    expect((r as { motivo?: string }).motivo).toContain("SMTP propio");
    expect(db.correos_envios.map((f) => [f.destinatario, f.estado, f.tipo, f.colegio_id])).toEqual([
      ["ana@ejemplo.cl", "rechazado", "confirmacion_cuenta", "c-porvenir"],
    ]);
    errorCorreo = { code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" };
    await expect(srv.reenviarActivacionDocenteImpl(e.token, "ana@ejemplo.cl", ORIGEN)).rejects.toThrow(/límite de correos/);
    expect(db.correos_envios[1]).toMatchObject({ estado: "rechazado", tipo: "reenvio_activacion" });
    errorCorreo = null;
    await srv.reenviarActivacionDocenteImpl(e.token, "ana@ejemplo.cl", ORIGEN);
    expect(db.correos_envios[2]).toMatchObject({ estado: "aceptado", proveedor: "supabase_auth" });
  });
  it("registro con un correo que ya tiene cuenta: no duplica el usuario", async () => {
    const e = await crear();
    const antes = Object.keys(usuarios).length;
    const r = await srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "X", run: "12.345.678-5", email: "otro@ejemplo.cl", password: "clave-segura", origen: ORIGEN });
    expect(r.estado).toBe("cuenta_existente");
    expect(Object.keys(usuarios)).toHaveLength(antes);
  });
});

describe("solicitudes y aprobación", () => {
  beforeEach(reset);
  const solicitar = (token: string, uid: string, run = "12.345.678-5", nombre = "Ana Soto") =>
    srv.solicitarIncorporacionImpl({ token, accessToken: `tok-${uid}`, nombre, run });

  it("la solicitud queda pendiente, asociada al colegio del enlace y sin rol", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    const r = await solicitar(e.token, "u-ana");
    expect(r).toMatchObject({ estado: "enviada", slug: "porvenir" });
    expect(db.solicitudes_docente).toHaveLength(1);
    expect(db.solicitudes_docente[0]).toMatchObject({ colegio_id: "c-porvenir", enlace_id: e.id, role: "docente", estado: "pendiente", run: "12.345.678-5", email: "ana@ejemplo.cl" });
    expect(rolesDe("u-ana")).toHaveLength(0);
    // Reintentar no duplica
    expect((await solicitar(e.token, "u-ana")).estado).toBe("ya_pendiente");
    expect(db.solicitudes_docente).toHaveLength(1);
    expect((await srv.miSolicitudDocenteImpl(e.token, "tok-u-ana")).solicitud?.estado).toBe("pendiente");
  });
  it("RUN inválido: no se envía", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    await expect(solicitar(e.token, "u-ana", "11.111.111-2")).rejects.toThrow(/RUN/);
  });
  it("un miembro del colegio (p. ej. administrador) no genera solicitud", async () => {
    const e = await crear();
    expect((await solicitar(e.token, "u-admin")).estado).toBe("ya_miembro");
    expect(db.solicitudes_docente).toHaveLength(0);
  });

  it("solo el administrador del colegio ve y resuelve solicitudes", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    await solicitar(e.token, "u-ana");
    const id = db.solicitudes_docente[0].id;
    await expect(srv.listarSolicitudesDocentesImpl("tok-u-docente-otro", "c-porvenir")).rejects.toThrow();
    await expect(srv.aprobarSolicitudDocenteImpl("tok-u-docente-otro", id, { tipo: "nueva" })).rejects.toThrow();
    await expect(srv.rechazarSolicitudDocenteImpl("tok-u-ana", id, "")).rejects.toThrow();
    expect(rolesDe("u-ana")).toHaveLength(0);
  });

  it("aprobar: rol docente (nunca otro), ficha sugerida por RUN y vinculada, sin duplicar", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    await solicitar(e.token, "u-ana");
    const lista = await srv.listarSolicitudesDocentesImpl("tok-u-admin", "c-porvenir");
    const s = lista.solicitudes[0];
    expect(s.sugerida).toBe("d1"); // coincide por RUN
    expect(lista.fichasLibres.map((f) => f.id)).toEqual(["d1", "d2"]);
    await srv.aprobarSolicitudDocenteImpl("tok-u-admin", s.id, { tipo: "existente", docenteId: "d1" });
    expect(rolesDe("u-ana").map((r) => r.role)).toEqual(["docente"]);
    expect(db.docentes.find((d) => d.id === "d1")).toMatchObject({ user_id: "u-ana", ficha: { rut: "12.345.678-5", email: "ana@ejemplo.cl" } });
    expect(db.docentes).toHaveLength(2);
    expect(db.profiles.find((p) => p.user_id === "u-ana")!.colegio_id).toBe("c-porvenir");
    expect(db.solicitudes_docente[0]).toMatchObject({ estado: "aprobada", docente_id: "d1", resuelta_por: "u-admin" });
    // Aprobar de nuevo no duplica nada
    expect(await srv.aprobarSolicitudDocenteImpl("tok-u-admin", s.id, { tipo: "nueva" })).toEqual({ ok: true, yaAprobada: true });
    expect(rolesDe("u-ana")).toHaveLength(1);
    expect(db.docentes).toHaveLength(2);
    // Ya es miembro: el enlace no genera otra solicitud
    expect((await solicitar(e.token, "u-ana")).estado).toBe("ya_miembro");
    expect((await srv.miSolicitudDocenteImpl(e.token, "tok-u-ana")).miembro).toBe(true);
  });
  it("aprobar creando ficha nueva con sus datos", async () => {
    const e = await crear();
    usuario("u-luis", "luis@ejemplo.cl", true);
    await solicitar(e.token, "u-luis", "15.432.678-2", "Luis Rojas");
    const id = db.solicitudes_docente[0].id;
    expect((await srv.listarSolicitudesDocentesImpl("tok-u-admin", "c-porvenir")).solicitudes[0].sugerida).toBeNull();
    await srv.aprobarSolicitudDocenteImpl("tok-u-admin", id, { tipo: "nueva" });
    const nueva = db.docentes.find((d) => d.user_id === "u-luis")!;
    expect(nueva).toMatchObject({ colegio_id: "c-porvenir", nombre: "Luis Rojas", ficha: { rut: "15.432.678-2", email: "luis@ejemplo.cl" } });
  });
  it("no vincula una ficha de otro colegio ni una ya tomada por otra cuenta", async () => {
    const e = await crear();
    usuario("u-luis", "luis@ejemplo.cl", true);
    await solicitar(e.token, "u-luis", "15.432.678-2", "Luis Rojas");
    const id = db.solicitudes_docente[0].id;
    db.docentes.push({ id: "d-otro", colegio_id: "c-otro", nombre: "X", user_id: null, ficha: {} });
    await expect(srv.aprobarSolicitudDocenteImpl("tok-u-admin", id, { tipo: "existente", docenteId: "d-otro" })).rejects.toThrow(/no pertenece/);
    db.docentes.find((d) => d.id === "d2")!.user_id = "u-alguien";
    await expect(srv.aprobarSolicitudDocenteImpl("tok-u-admin", id, { tipo: "existente", docenteId: "d2" })).rejects.toThrow(/otra cuenta/);
  });
  it("rechazar: sin rol; la persona no puede volver a solicitar con el enlace, el admin puede revertir", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    await solicitar(e.token, "u-ana");
    const id = db.solicitudes_docente[0].id;
    await srv.rechazarSolicitudDocenteImpl("tok-u-admin", id, "No trabaja aquí");
    expect(db.solicitudes_docente[0]).toMatchObject({ estado: "rechazada", motivo_rechazo: "No trabaja aquí" });
    expect(rolesDe("u-ana")).toHaveLength(0);
    expect((await solicitar(e.token, "u-ana")).estado).toBe("rechazada");
    expect(db.solicitudes_docente).toHaveLength(1);
    await expect(srv.rechazarSolicitudDocenteImpl("tok-u-admin", id, "")).rejects.toThrow(/pendientes/);
    await srv.aprobarSolicitudDocenteImpl("tok-u-admin", id, { tipo: "ninguna" });
    expect(rolesDe("u-ana").map((r) => r.role)).toEqual(["docente"]);
  });
  it("enlace reutilizable por varios docentes; revocado o vencido no admite solicitudes", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    usuario("u-luis", "luis@ejemplo.cl", true);
    await solicitar(e.token, "u-ana");
    await solicitar(e.token, "u-luis", "15.432.678-2", "Luis Rojas");
    expect(db.solicitudes_docente).toHaveLength(2);
    expect((await srv.listarEnlacesDocentesImpl("tok-u-admin", "c-porvenir"))[0]).toMatchObject({ solicitudes: 2, pendientes: 2 });
    usuario("u-eva", "eva@ejemplo.cl", true);
    await srv.revocarEnlaceDocentesImpl("tok-u-admin", e.id);
    await expect(solicitar(e.token, "u-eva", "15.432.678-2", "Eva")).rejects.toThrow(/revocada/);
    const e2 = await crear();
    db.invitaciones_enlace.find((x) => x.id === e2.id)!.expires_at = "2020-01-01T00:00:00Z";
    await expect(solicitar(e2.token, "u-eva", "15.432.678-2", "Eva")).rejects.toThrow(/venció/);
    await expect(
      srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "N", run: "15.432.678-2", email: "n@ejemplo.cl", password: "clave-segura", origen: ORIGEN }),
    ).rejects.toThrow(/revocada/);
  });
  it("sin sesión válida no se solicita", async () => {
    const e = await crear();
    await expect(srv.solicitarIncorporacionImpl({ token: e.token, accessToken: "falso", nombre: "A", run: "15.432.678-2" })).rejects.toThrow();
  });
});
