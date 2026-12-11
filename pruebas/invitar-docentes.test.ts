// «Invitar docentes»: enlace exclusivo del colegio, con vencimiento, revocable, sin duplicar
// usuarios ni membresías. Supabase se simula en memoria.
import { describe, it, expect, beforeEach, mock } from "bun:test";

type Fila = Record<string, any>;
const db: Record<string, Fila[]> = {};
const usuarios: Record<string, { id: string; email: string; email_confirmed_at: string | null }> = {};
const tokens: Record<string, string> = {}; // accessToken -> uid
const correos: { email: string; redirect?: string }[] = [];
let seq = 0;

function reset() {
  for (const k of Object.keys(db)) delete db[k];
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  for (const k of Object.keys(tokens)) delete tokens[k];
  correos.length = 0;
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
    docentes: [{ id: "d1", colegio_id: "c-porvenir", user_id: null, invited_email: "ana@ejemplo.cl", ficha: {} }],
    invitaciones_enlace: [] as Fila[],
    invitaciones_enlace_usos: [] as Fila[],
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
  const filas = () => (db[tabla] ??= []).filter((r) => filtros.every((f) => f(r)));
  const ejecutar = () => {
    if (op === "insert") {
      const r = { id: `id-${++seq}`, created_at: new Date().toISOString(), usos: 0, ultimo_uso_at: null, revoked_at: null, ...datos };
      if (tabla === "invitaciones_enlace" && db[tabla].some((x) => x.token === r.token)) return { data: null, error: { message: "dup" } };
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
    return { data: rs, error: null, count: rs.length };
  };
  const q: any = {
    select: (_c?: string, o?: any) => {
      conSelect = true;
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
      createUser: async (a: { email: string; email_confirm: boolean }) => {
        const id = `u-${++seq}`;
        usuarios[id] = { id, email: a.email, email_confirmed_at: a.email_confirm ? "now" : null };
        tokens[`tok-${id}`] = id;
        return { data: { user: usuarios[id] }, error: null };
      },
    },
    resend: async (a: { email: string; options?: { emailRedirectTo?: string } }) => {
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

  it("registro: crea la cuenta sin confirmar, envía activación y no otorga rol todavía", async () => {
    const e = await crear();
    const r = await srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "Ana Soto", email: "Ana@Ejemplo.cl", password: "clave-segura", origen: ORIGEN });
    expect(r.estado).toBe("activacion_enviada");
    const nuevo = Object.values(usuarios).find((u) => u.email === "ana@ejemplo.cl")!;
    expect(nuevo.email_confirmed_at).toBeNull();
    expect(correos[0]).toEqual({ email: "ana@ejemplo.cl", redirect: `${ORIGEN}/unirse/${e.token}` });
    expect(rolesDe(nuevo.id)).toHaveLength(0);
    // Sin confirmar el correo no puede aceptar
    await expect(srv.aceptarEnlaceDocentesImpl(e.token, `tok-${nuevo.id}`)).rejects.toThrow(/confirma tu correo/);
    expect(rolesDe(nuevo.id)).toHaveLength(0);
  });
  it("registro con un correo que ya tiene cuenta: no duplica el usuario", async () => {
    const e = await crear();
    const antes = Object.keys(usuarios).length;
    const r = await srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "X", email: "otro@ejemplo.cl", password: "clave-segura", origen: ORIGEN });
    expect(r.estado).toBe("cuenta_existente");
    expect(Object.keys(usuarios)).toHaveLength(antes);
  });

  it("aceptar: rol docente en el colegio del enlace, perfil en ese colegio y ficha vinculada", async () => {
    const e = await crear();
    usuario("u-ana", "ana@ejemplo.cl", true);
    const r = await srv.aceptarEnlaceDocentesImpl(e.token, "tok-u-ana");
    expect(r).toMatchObject({ slug: "porvenir", resultado: "vinculado" });
    expect(rolesDe("u-ana").map(({ user_id, colegio_id, role }) => ({ user_id, colegio_id, role }))).toEqual([{ user_id: "u-ana", colegio_id: "c-porvenir", role: "docente" }]);
    expect(db.profiles.find((p) => p.user_id === "u-ana")!.colegio_id).toBe("c-porvenir");
    expect(db.docentes[0].user_id).toBe("u-ana");
    expect(db.invitaciones_enlace[0].usos).toBe(1);
    // Aceptar dos veces no duplica la membresía ni el uso
    const r2 = await srv.aceptarEnlaceDocentesImpl(e.token, "tok-u-ana");
    expect(r2.resultado).toBe("ya_miembro");
    expect(rolesDe("u-ana")).toHaveLength(1);
    expect(db.invitaciones_enlace_usos).toHaveLength(1);
    expect(db.invitaciones_enlace[0].usos).toBe(1);
  });
  it("quien ya pertenece al colegio (p. ej. administrador) no recibe otra membresía", async () => {
    const e = await crear();
    const r = await srv.aceptarEnlaceDocentesImpl(e.token, "tok-u-admin");
    expect(r.resultado).toBe("ya_miembro");
    expect(rolesDe("u-admin")).toEqual([{ user_id: "u-admin", colegio_id: "c-porvenir", role: "admin" }]);
  });
  it("un miembro de otro colegio queda además como docente en este (sin tocar su otro rol)", async () => {
    const e = await crear();
    await srv.aceptarEnlaceDocentesImpl(e.token, "tok-u-docente-otro");
    expect(rolesDe("u-docente-otro")).toHaveLength(2);
    expect(rolesDe("u-docente-otro").find((r) => r.colegio_id === "c-otro")!.role).toBe("admin");
  });
  it("enlace revocado o vencido: no se puede registrar ni aceptar", async () => {
    const e = await crear();
    usuario("u-luis", "luis@ejemplo.cl", true);
    await srv.revocarEnlaceDocentesImpl("tok-u-admin", e.id);
    await expect(srv.aceptarEnlaceDocentesImpl(e.token, "tok-u-luis")).rejects.toThrow(/revocada/);
    await expect(
      srv.registrarDocenteConEnlaceImpl({ token: e.token, nombre: "L", email: "nuevo@ejemplo.cl", password: "clave-segura", origen: ORIGEN }),
    ).rejects.toThrow(/revocada/);
    const e2 = await crear();
    db.invitaciones_enlace.find((x) => x.id === e2.id)!.expires_at = "2020-01-01T00:00:00Z";
    await expect(srv.aceptarEnlaceDocentesImpl(e2.token, "tok-u-luis")).rejects.toThrow(/venció/);
    expect(rolesDe("u-luis")).toHaveLength(0);
  });
  it("sin sesión válida no se acepta", async () => {
    const e = await crear();
    await expect(srv.aceptarEnlaceDocentesImpl(e.token, "token-falso")).rejects.toThrow();
  });
});
