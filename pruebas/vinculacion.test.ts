/* eslint-disable @typescript-eslint/no-explicit-any -- simulación en memoria de Supabase */
// Seguridad de vinculación de cuentas (docentes, invitaciones, familias, colegios).
// Supabase se simula en memoria con la semántica real de `ilike` de PostgREST («%», «_» y «*»
// son comodines salvo escapados), para que las comparaciones inseguras anteriores fallen aquí.
import { describe, it, expect, beforeEach, mock } from "bun:test";

type Fila = Record<string, any>;
const db: Record<string, Fila[]> = {};
const usuarios: Record<
  string,
  { id: string; email: string; email_confirmed_at: string | null; user_metadata?: any }
> = {};
const tokens: Record<string, string> = {};
const correosEnviados: { email: string; redirect?: string }[] = [];
let seq = 0;

// ---- ilike con la semántica de Postgres/PostgREST -------------------------------------------
function likeARegex(patron: string): RegExp {
  let re = "";
  for (let i = 0; i < patron.length; i++) {
    const ch = patron[i];
    if (ch === "\\" && i + 1 < patron.length) {
      re += patron[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "%" || ch === "*") re += "[\\s\\S]*";
    else if (ch === "_") re += "[\\s\\S]";
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}
function ilike(valor: unknown, patron: string) {
  return typeof valor === "string" && likeARegex(patron).test(valor);
}
function columna(r: Fila, col: string) {
  if (col.includes("->>")) {
    const [a, b] = col.split("->>");
    return r[a]?.[b] ?? null;
  }
  return r[col];
}
/** Parsea un filtro `.or()` de PostgREST: `col.op.valor` separados por comas (valores entre comillas). */
function parseOr(expr: string): ((r: Fila) => boolean)[] {
  const partes: string[] = [];
  let cur = "";
  let enComillas = false;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "\\" && enComillas) {
      cur += ch + expr[++i];
      continue;
    }
    if (ch === '"') enComillas = !enComillas;
    if (ch === "," && !enComillas) {
      partes.push(cur);
      cur = "";
    } else cur += ch;
  }
  partes.push(cur);
  return partes.map((p) => {
    const [, col, op, crudo] = p.match(/^(.+?)\.(ilike|eq)\.(.*)$/)!;
    const val = crudo.startsWith('"') ? crudo.slice(1, -1).replace(/\\(.)/g, "$1") : crudo;
    if (op === "eq") return (r: Fila) => String(columna(r, col)) === val;
    return (r: Fila) => ilike(columna(r, col), val);
  });
}

function consulta(tabla: string) {
  const filtros: ((r: Fila) => boolean)[] = [];
  let op: "select" | "update" | "upsert" | "insert" | "delete" = "select";
  let datos: any = null;
  let opciones: any = {};
  let limite = Infinity;
  let devolver = false;
  const filas = () => (db[tabla] ??= []).filter((r) => filtros.every((f) => f(r)));
  const ejecutar = () => {
    if (op === "update") {
      const afectadas = filas();
      afectadas.forEach((r) => Object.assign(r, datos));
      return { data: devolver ? afectadas.map((r) => ({ ...r })) : null, error: null };
    }
    if (op === "upsert" || op === "insert") {
      const arr = Array.isArray(datos) ? datos : [datos];
      const nuevas: Fila[] = [];
      for (const d of arr) {
        const claves = (opciones.onConflict ?? "id").split(",");
        const existe = db[tabla].find((r) => claves.every((k: string) => r[k] === d[k]));
        if (existe) {
          if (op === "insert") return { data: null, error: { message: "duplicate key" } };
          if (!opciones.ignoreDuplicates) Object.assign(existe, d);
        } else {
          const fila = { id: `id-${++seq}`, ...d };
          db[tabla].push(fila);
          nuevas.push({ ...fila });
        }
      }
      return { data: devolver ? nuevas : null, error: null };
    }
    if (op === "delete") {
      const quitar = new Set(filas());
      db[tabla] = db[tabla].filter((r) => !quitar.has(r));
      return { data: null, error: null };
    }
    return {
      data: filas()
        .slice(0, limite)
        .map((r) => ({ ...r })),
      error: null,
    };
  };
  const q: any = {
    select: () => {
      if (op !== "select") devolver = true;
      return q;
    },
    eq: (c: string, v: unknown) => (filtros.push((r) => columna(r, c) === v), q),
    neq: (c: string, v: unknown) => (filtros.push((r) => columna(r, c) !== v), q),
    is: (c: string, v: unknown) => (filtros.push((r) => (columna(r, c) ?? null) === v), q),
    in: (c: string, vs: unknown[]) => (filtros.push((r) => vs.includes(columna(r, c))), q),
    gt: (c: string, v: string) => (filtros.push((r) => columna(r, c) > v), q),
    ilike: (c: string, p: string) => (filtros.push((r) => ilike(columna(r, c), p)), q),
    filter: (c: string, o: string, p: string) => {
      if (o !== "ilike") throw new Error("filtro no simulado");
      filtros.push((r) => ilike(columna(r, c), p));
      return q;
    },
    not: (c: string, o: string, v: unknown) => {
      if (o === "in") {
        const lista = String(v).replace(/[()]/g, "").split(",");
        filtros.push((r) => !lista.includes(String(columna(r, c))));
      } else if (o === "is") filtros.push((r) => (columna(r, c) ?? null) !== v);
      return q;
    },
    or: (expr: string) => {
      const ors = parseOr(expr);
      filtros.push((r) => ors.some((f) => f(r)));
      return q;
    },
    order: () => q,
    limit: (n: number) => ((limite = n), q),
    update: (d: any) => ((op = "update"), (datos = d), q),
    upsert: (d: any, o: any = {}) => ((op = "upsert"), (datos = d), (opciones = o), q),
    insert: (d: any) => ((op = "insert"), (datos = d), (opciones = {}), q),
    delete: () => ((op = "delete"), q),
    maybeSingle: async () => {
      const r = ejecutar();
      const arr = r.data ?? [];
      if (arr.length > 1) return { data: null, error: { message: "multiple rows" } };
      return { data: arr[0] ?? null, error: r.error };
    },
    single: async () => {
      const r = ejecutar();
      return { data: (r.data ?? [])[0] ?? null, error: r.error };
    },
    then: (ok: any, ko: any) => Promise.resolve(ejecutar()).then(ok, ko),
  };
  return q;
}

const admin = {
  from: (t: string) => consulta(t),
  auth: {
    admin: {
      getUserById: async (id: string) => ({
        data: { user: usuarios[id] ?? null },
        error: usuarios[id] ? null : { message: "no" },
      }),
      createUser: async (a: { email: string; email_confirm: boolean; user_metadata?: any }) => {
        if (Object.values(usuarios).some((u) => u.email === a.email)) {
          return { data: null, error: { code: "email_exists", message: "already registered" } };
        }
        const id = `u-${++seq}`;
        usuarios[id] = {
          id,
          email: a.email,
          email_confirmed_at: a.email_confirm ? "2026-01-01" : null,
          user_metadata: a.user_metadata,
        };
        db.profiles.push({ user_id: id, email: a.email, colegio_id: null });
        return { data: { user: usuarios[id] }, error: null };
      },
      deleteUser: async () => ({ error: null }),
    },
    resend: async (a: { email: string; options?: { emailRedirectTo?: string } }) => {
      correosEnviados.push({ email: a.email, redirect: a.options?.emailRedirectTo });
      return { error: null };
    },
  },
};

mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: admin }));
mock.module("@/lib/correo.server", () => ({
  registrarEnvio: async () => {},
  resultadoAuth: (e: unknown) =>
    e
      ? { estado: "rechazado", error: "x", proveedorId: null }
      : { estado: "aceptado", error: null, proveedorId: null },
  sitioPublico: () => "https://horarioes.cloud",
}));
mock.module("@/lib/docentes.server", () => ({
  findUserByEmail: async (e: string) =>
    Object.values(usuarios).find((u) => u.email === e.trim().toLowerCase())?.id ?? null,
}));
mock.module("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getClaims: async (t: string) =>
        tokens[t]
          ? { data: { claims: { sub: tokens[t] } }, error: null }
          : { data: null, error: { message: "jwt" } },
    },
  }),
}));

const cc = await import("@/lib/correo-coincidencia");
const vin = await import("@/lib/vinculacion.server");
const ten = await import("@/lib/tenant.server");
const apo = await import("@/lib/apoderados.server");

const FUTURO = "2099-01-01T00:00:00Z";
function usuario(id: string, email: string, confirmado = true) {
  usuarios[id] = { id, email, email_confirmed_at: confirmado ? "2026-01-01T00:00:00Z" : null };
  tokens[`tok-${id}`] = id;
  db.profiles.push({ user_id: id, email, colegio_id: null });
}
function reset() {
  for (const k of Object.keys(db)) delete db[k];
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  for (const k of Object.keys(tokens)) delete tokens[k];
  correosEnviados.length = 0;
  Object.assign(db, {
    colegios: [
      { id: "c-a", nombre: "Colegio A", slug: "colegio-a", activo: true },
      { id: "c-b", nombre: "Colegio B", slug: "colegio-b", activo: true },
      { id: "c-x", nombre: "Colegio X", slug: "colegio_x", activo: true },
    ],
    user_roles: [] as Fila[],
    profiles: [] as Fila[],
    invitaciones: [] as Fila[],
    docentes: [] as Fila[],
    matriculas: [] as Fila[],
    alumnos: [] as Fila[],
    cursos: [{ id: "k1", nombre: "1° A", nivel: "1" }],
    intranet_publicaciones: [
      { id: "p-a", colegio_id: "c-a", activo: true },
      { id: "p-b", colegio_id: "c-b", activo: true },
    ],
    intranet_documentos: [] as Fila[],
    asistencias: [],
    calificaciones: [],
    asignaturas: [],
    atrasos: [],
    anotaciones: [],
  });
}
beforeEach(reset);

// ---------------------------------------------------------------------------------------------
describe("comparación de correos", () => {
  it("compara el correo completo, sin mayúsculas ni espacios", () => {
    expect(cc.mismoCorreo(" Ana@Colegio.CL ", "ana@colegio.cl")).toBe(true);
    expect(cc.mismoCorreo("ana_rojas@x.cl", "ana.rojas@x.cl")).toBe(false);
    expect(cc.mismoCorreo("", "")).toBe(false);
    expect(cc.mismoCorreo(null, null)).toBe(false);
  });
  it("escapa los comodines de LIKE", () => {
    expect(cc.patronIlike("a_b%c\\d")).toBe("a\\_b\\%c\\\\d");
    expect(ilike("ana.rojas@x.cl", cc.patronIlike("ana_rojas@x.cl"))).toBe(false);
    expect(ilike("ana_rojas@x.cl", cc.patronIlike("ana_rojas@x.cl"))).toBe(true);
  });
  it("en texto libre reconoce el correo exacto, no una subcadena", () => {
    const t = "María Pérez, fono 912345678, maria@x.cl; papá: pedro.p@x.cl.";
    expect(cc.extraerCorreos(t)).toEqual(["maria@x.cl", "pedro.p@x.cl"]);
    expect(cc.textoContieneCorreo(t, "a@x.cl")).toBe(false);
    expect(cc.textoContieneCorreo(t, "MARIA@x.cl")).toBe(true);
    expect(cc.textoContieneCorreo(t, "pedro.p@x.cl")).toBe(true);
  });
  it("filtroOrCorreo produce un filtro válido aun con comillas o comas", () => {
    const f = cc.filtroOrCorreo(["a", "b"], 'x,"y"@z.cl');
    expect(f).toBe('a.ilike."x,\\"y\\"@z.cl",b.ilike."x,\\"y\\"@z.cl"');
  });
});

// ---------------------------------------------------------------------------------------------
describe("fichas docentes", () => {
  it("no vincula por comodín «_» ni reasigna la ficha de otra cuenta", async () => {
    usuario("u-ana", "ana_rojas@x.cl");
    db.docentes.push(
      {
        id: "d-otra",
        colegio_id: "c-a",
        user_id: null,
        invited_email: "ana.rojas@x.cl",
        ficha: {},
      },
      {
        id: "d-ajena",
        colegio_id: "c-a",
        user_id: "u-otro",
        invited_email: "ana_rojas@x.cl",
        ficha: {},
      },
      {
        id: "d-propia",
        colegio_id: "c-a",
        user_id: null,
        invited_email: null,
        ficha: { email: "ANA_ROJAS@x.cl" },
      },
    );
    const r = await vin.vincularFichasDocente("u-ana", "ana_rojas@x.cl", "c-a");
    expect(r).toEqual([{ id: "d-propia", colegio_id: "c-a", nueva: true }]);
    expect(db.docentes.find((d) => d.id === "d-otra")!.user_id).toBeNull();
    expect(db.docentes.find((d) => d.id === "d-ajena")!.user_id).toBe("u-otro");
  });
  it("acotado a un colegio no toca fichas de otro", async () => {
    db.docentes.push({
      id: "d-b",
      colegio_id: "c-b",
      user_id: null,
      invited_email: "p@x.cl",
      ficha: {},
    });
    expect(await vin.vincularFichasDocente("u-p", "p@x.cl", "c-a")).toEqual([]);
    expect(db.docentes[0].user_id).toBeNull();
  });
  it("correoConfirmado es null si la cuenta no confirmó su correo", async () => {
    usuario("u-nc", "nc@x.cl", false);
    expect(await vin.correoConfirmado("u-nc")).toBeNull();
    usuario("u-c", "C@X.cl", true);
    expect(await vin.correoConfirmado("u-c")).toBe("c@x.cl");
  });
});

// ---------------------------------------------------------------------------------------------
describe("invitaciones y vinculación al iniciar sesión", () => {
  it("linkPendingInvitations: sin correo confirmado no vincula nada", async () => {
    usuario("u-nc", "doc@x.cl", false);
    db.invitaciones.push({
      id: "i1",
      colegio_id: "c-a",
      email: "doc@x.cl",
      role: "admin",
      accepted_at: null,
      expires_at: FUTURO,
    });
    db.docentes.push({
      id: "d1",
      colegio_id: "c-a",
      user_id: null,
      invited_email: "doc@x.cl",
      ficha: {},
    });
    expect(await ten.linkPendingInvitationsImpl("tok-u-nc")).toEqual([]);
    expect(db.user_roles).toEqual([]);
    expect(db.docentes[0].user_id).toBeNull();
  });
  it("linkPendingInvitations: correo exacto confirmado; ignora parecidos y fichas ajenas", async () => {
    usuario("u-d", "doc_1@x.cl");
    db.invitaciones.push(
      {
        id: "i-ok",
        colegio_id: "c-a",
        email: "DOC_1@x.cl",
        role: "docente",
        accepted_at: null,
        expires_at: FUTURO,
      },
      {
        id: "i-parecida",
        colegio_id: "c-b",
        email: "docX1@x.cl",
        role: "admin",
        accepted_at: null,
        expires_at: FUTURO,
      },
      {
        id: "i-vencida",
        colegio_id: "c-b",
        email: "doc_1@x.cl",
        role: "admin",
        accepted_at: null,
        expires_at: "2000-01-01",
      },
    );
    db.docentes.push(
      { id: "d-a", colegio_id: "c-a", user_id: null, invited_email: "doc_1@x.cl", ficha: {} },
      {
        id: "d-b-ajena",
        colegio_id: "c-b",
        user_id: "u-otro",
        invited_email: "doc_1@x.cl",
        ficha: {},
      },
      {
        id: "d-x-libre",
        colegio_id: "c-x",
        user_id: null,
        invited_email: null,
        ficha: { email: "doc_1@x.cl" },
      },
    );
    const r = await ten.linkPendingInvitationsImpl("tok-u-d");
    expect(r).toEqual([
      { colegio_id: "c-a", role: "docente" },
      { colegio_id: "c-x", role: "docente" },
    ]);
    expect(db.user_roles.map((x) => `${x.colegio_id}:${x.role}`).sort()).toEqual([
      "c-a:docente",
      "c-x:docente",
    ]);
    expect(db.invitaciones.find((i) => i.id === "i-parecida")!.accepted_at).toBeNull();
    expect(db.docentes.find((d) => d.id === "d-b-ajena")!.user_id).toBe("u-otro");
    expect(db.docentes.find((d) => d.id === "d-a")!.user_id).toBe("u-d");
  });
  it("acceptInvitacion sin sesión: crea cuenta SIN confirmar, envía activación y no otorga rol", async () => {
    db.invitaciones.push({
      id: "i1",
      token: "tok-inv-123",
      colegio_id: "c-a",
      email: "nueva@x.cl",
      role: "admin",
      accepted_at: null,
      expires_at: FUTURO,
    });
    const r = await ten.acceptInvitacionImpl({
      token: "tok-inv-123",
      password: "secreta123",
      fullName: "N",
    });
    expect(r).toEqual({ estado: "activacion_enviada", email: "nueva@x.cl" });
    const u = Object.values(usuarios).find((x) => x.email === "nueva@x.cl")!;
    expect(u.email_confirmed_at).toBeNull();
    expect(correosEnviados).toEqual([
      { email: "nueva@x.cl", redirect: "https://horarioes.cloud/invitacion/tok-inv-123" },
    ]);
    expect(db.user_roles).toEqual([]);
    expect(db.invitaciones[0].accepted_at).toBeNull();
  });
  it("acceptInvitacion con sesión: exige correo confirmado e igual al invitado", async () => {
    db.invitaciones.push({
      id: "i1",
      token: "tok-inv-123",
      colegio_id: "c-a",
      email: "doc@x.cl",
      role: "docente",
      accepted_at: null,
      expires_at: FUTURO,
    });
    usuario("u-nc", "doc@x.cl", false);
    await expect(
      ten.acceptInvitacionImpl({ token: "tok-inv-123", accessToken: "tok-u-nc" }),
    ).rejects.toThrow(/Confirma tu correo/);
    usuario("u-otro", "otro@x.cl", true);
    await expect(
      ten.acceptInvitacionImpl({ token: "tok-inv-123", accessToken: "tok-u-otro" }),
    ).rejects.toThrow(/otro correo/);
    delete usuarios["u-nc"];
    usuario("u-ok", "doc@x.cl", true);
    db.docentes.push({
      id: "d1",
      colegio_id: "c-a",
      user_id: null,
      invited_email: "doc@x.cl",
      ficha: {},
    });
    const r = await ten.acceptInvitacionImpl({ token: "tok-inv-123", accessToken: "tok-u-ok" });
    expect(r).toEqual({ estado: "aceptada", slug: "colegio-a" });
    expect(db.user_roles).toEqual([
      expect.objectContaining({ user_id: "u-ok", colegio_id: "c-a", role: "docente" }),
    ]);
    expect(db.docentes[0].user_id).toBe("u-ok");
  });
  it("registerOrganization: la cuenta queda sin confirmar y se envía activación", async () => {
    const r = await ten.registerOrganizationImpl({
      nombre: "Nuevo",
      slug: "nuevo",
      adminEmail: "Dueno@x.cl",
      adminPassword: "secreta123",
      adminName: "D",
    });
    expect(r.estado).toBe("activacion_enviada");
    const u = Object.values(usuarios).find((x) => x.email === "dueno@x.cl")!;
    expect(u.email_confirmed_at).toBeNull();
    expect(correosEnviados[0].redirect).toBe("https://horarioes.cloud/c/nuevo/login");
  });
  it("el identificador de colegio con «_» no coincide con otro por comodín", async () => {
    usuario("u-sa", "sa@x.cl");
    db.user_roles.push({ user_id: "u-sa", colegio_id: null, role: "superadmin" });
    await expect(ten.validateAndSetActiveColegioImpl("tok-u-sa", "colegio-x")).rejects.toThrow(
      /no encontrado/,
    );
    const c = await ten.validateAndSetActiveColegioImpl("tok-u-sa", "colegio_x");
    expect(c.id).toBe("c-x");
  });
});

// ---------------------------------------------------------------------------------------------
describe("acceso al colegio (/c/slug/login)", () => {
  it("sin rol ni invitación ni ficha: no entra", async () => {
    usuario("u-1", "x@x.cl");
    await expect(ten.validateAndSetActiveColegioImpl("tok-u-1", "colegio-a")).rejects.toThrow(
      /No perteneces/,
    );
  });
  it("correo no confirmado: no se vincula aunque haya ficha", async () => {
    usuario("u-1", "doc@x.cl", false);
    db.docentes.push({
      id: "d1",
      colegio_id: "c-a",
      user_id: null,
      invited_email: "doc@x.cl",
      ficha: {},
    });
    await expect(ten.validateAndSetActiveColegioImpl("tok-u-1", "colegio-a")).rejects.toThrow(
      /No perteneces/,
    );
    expect(db.docentes[0].user_id).toBeNull();
  });
  it("ficha docente con su correo exacto: entra como docente", async () => {
    usuario("u-1", "doc@x.cl");
    db.docentes.push({
      id: "d1",
      colegio_id: "c-a",
      user_id: null,
      invited_email: null,
      ficha: { email: "doc@x.cl" },
    });
    await ten.validateAndSetActiveColegioImpl("tok-u-1", "colegio-a");
    expect(db.user_roles).toEqual([
      expect.objectContaining({ user_id: "u-1", colegio_id: "c-a", role: "docente" }),
    ]);
    expect(db.profiles.find((p) => p.user_id === "u-1")!.colegio_id).toBe("c-a");
  });
  it("familia: se le indica el Portal Apoderados y no recibe rol", async () => {
    usuario("u-f", "familia@x.cl");
    db.matriculas.push({
      id: "m1",
      colegio_id: "c-a",
      estado: "aprobada",
      apoderado_titular_email: "Familia@x.cl",
      apoderado_suplente_email: null,
    });
    await expect(ten.validateAndSetActiveColegioImpl("tok-u-f", "colegio-a")).rejects.toThrow(
      /Portal Apoderados/,
    );
    expect(db.user_roles).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("portal de apoderados", () => {
  function familia() {
    usuario("u-f", "a@x.cl");
    db.alumnos.push(
      {
        id: "al-1",
        colegio_id: "c-a",
        nombres: "Hijo",
        apellidos: "Uno",
        rut: "1-9",
        numero_lista: 1,
        curso_id: "k1",
        apoderado: "Mamá maria@x.cl",
      },
      {
        id: "al-2",
        colegio_id: "c-a",
        nombres: "Hija",
        apellidos: "Dos",
        rut: "2-7",
        numero_lista: 2,
        curso_id: "k1",
        apoderado: "Papá a@x.cl",
      },
      {
        id: "al-3",
        colegio_id: "c-b",
        nombres: "Otro",
        apellidos: "Tres",
        rut: "3-5",
        numero_lista: 1,
        curso_id: "k1",
        apoderado: null,
      },
    );
    db.matriculas.push({
      id: "m-rech",
      colegio_id: "c-b",
      alumno_id: "al-3",
      estado: "rechazada",
      apoderado_titular_email: "a@x.cl",
      apoderado_suplente_email: null,
    });
  }
  it("solo ve a sus pupilos por correo exacto (no por subcadena ni matrícula rechazada)", async () => {
    familia();
    const r = await apo.getApoderadoAlumnosImpl("u-f");
    expect(r.map((p) => p.id)).toEqual(["al-2"]);
  });
  it("sin correo confirmado no ve nada", async () => {
    familia();
    usuarios["u-f"].email_confirmed_at = null;
    await expect(apo.getApoderadoAlumnosImpl("u-f")).rejects.toThrow(/Confirma tu correo/);
  });
  it("personal de un colegio no lee la ficha de un alumno de otro colegio", async () => {
    familia();
    usuario("u-doc", "doc@x.cl");
    db.user_roles.push({ user_id: "u-doc", colegio_id: "c-a", role: "docente" });
    await expect(apo.getFichaAlumnoApoderadoImpl("u-doc", "al-3", "c-a")).rejects.toThrow(
      /autorización/,
    );
    await expect(apo.getFichaAlumnoApoderadoImpl("u-doc", "al-3")).rejects.toThrow(/autorización/);
    // y sí la de su colegio
    await expect(apo.getFichaAlumnoApoderadoImpl("u-doc", "al-1")).resolves.toBeDefined();
  });
  it("una familia no lee la ficha de un alumno ajeno de su mismo colegio", async () => {
    familia();
    await expect(apo.getFichaAlumnoApoderadoImpl("u-f", "al-1")).rejects.toThrow(/autorización/);
    await expect(apo.getFichaAlumnoApoderadoImpl("u-f", "al-2")).resolves.toBeDefined();
  });
  it("la intranet de otro colegio no se entrega aunque se pida su id", async () => {
    familia();
    expect(await apo.getIntranetPublicacionesSecureImpl("u-f", "c-b")).toEqual([]);
    const propia = await apo.getIntranetPublicacionesSecureImpl("u-f", "c-a");
    expect(propia.map((p: any) => p.id)).toEqual(["p-a"]);
  });
  it("activación de apoderado: no reconoce un correo que solo es subcadena", async () => {
    familia();
    delete usuarios["u-f"];
    const r = await apo.loginOrActivateApoderadoImpl("ia@x.cl", "A1-9");
    expect(r.status).toBe("unregistered_email");
  });
  it("ensureApoderadoLinked: asigna viewer en el colegio de su matrícula vigente", async () => {
    usuario("u-g", "g@x.cl");
    db.matriculas.push({
      id: "m1",
      colegio_id: "c-b",
      alumno_id: null,
      estado: "solicitada",
      apoderado_titular_email: "g@x.cl",
      apoderado_suplente_email: null,
    });
    const r = await apo.ensureApoderadoLinkedImpl("u-g");
    expect(r.colegioId).toBe("c-b");
    expect(db.user_roles).toEqual([
      expect.objectContaining({ user_id: "u-g", colegio_id: "c-b", role: "viewer" }),
    ]);
  });
});
