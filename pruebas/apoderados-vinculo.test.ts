// C1 — Vínculo exacto apoderado/docente ↔ correo: aislamiento familiar y manipulación de identificadores.
// Uso: bun test pruebas/apoderados-vinculo.test.ts
//
// La base simulada reproduce la semántica real de `ilike` en PostgreSQL/PostgREST: `%` y `_` son
// comodines, `\` escapa, y PostgREST traduce `*` a `%`. Los filtros `.or()` hacen fallar la prueba:
// el código corregido no debe construir filtros con texto del usuario.
import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

type Fila = Record<string, any>;
const db: Record<string, Fila[]> = {};
const usuarios: Record<string, { id: string; email: string; confirmado: boolean }> = {};
const consultasOr: string[] = [];

// Enum app_role tal como está HOY en producción (inventario de solo lectura, 10-12-2026): NO contiene
// «apoderado». Con `enumAppRole` definido, la base simulada rechaza escribir en user_roles un rol
// fuera del enum, con el mismo error que PostgreSQL. Con `fallaEscrituraRoles` rechaza cualquier
// escritura en user_roles (fallo genérico).
const ENUM_PRODUCCION = ["admin", "editor", "viewer", "utp", "docente", "superadmin", "direccion", "inspectoria"];
const simulacion = { enumAppRole: null as string[] | null, fallaEscrituraRoles: false };

function likeARegex(patron: string): RegExp {
  let re = "";
  const p = patron.replace(/\*/g, "%"); // PostgREST: * equivale a %
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "\\" && i + 1 < p.length) {
      re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "%") re += "[\\s\\S]*";
    else if (ch === "_") re += "[\\s\\S]";
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

function valor(fila: Fila, col: string) {
  if (col.includes("->>")) {
    const [a, b] = col.split("->>");
    const v = fila[a]?.[b];
    return v == null ? null : String(v);
  }
  return fila[col];
}

function consulta(tabla: string) {
  const filtros: Array<(r: Fila) => boolean> = [];
  let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  let payload: any = null;
  let limite: number | null = null;
  const filas = () => (db[tabla] ??= []).filter((r) => filtros.every((f) => f(r)));
  const ilike = (col: string, pat: string) => {
    const re = likeARegex(pat);
    filtros.push((r) => {
      const v = valor(r, col);
      return v != null && re.test(String(v));
    });
  };
  const q: any = {
    select: () => q,
    eq: (c: string, v: any) => (filtros.push((r) => valor(r, c) === v), q),
    neq: (c: string, v: any) => (filtros.push((r) => valor(r, c) !== v), q),
    is: (c: string, v: any) => (filtros.push((r) => (valor(r, c) ?? null) === v), q),
    not: (c: string, o: string, v: any) => {
      if (o === "is") filtros.push((r) => (valor(r, c) ?? null) !== v);
      return q;
    },
    in: (c: string, vs: any[]) => (filtros.push((r) => vs.includes(valor(r, c))), q),
    gt: (c: string, v: any) => (filtros.push((r) => valor(r, c) > v), q),
    ilike: (c: string, p: string) => (ilike(c, p), q),
    filter: (c: string, o: string, p: string) => {
      if (o !== "ilike") throw new Error("operador no simulado: " + o);
      ilike(c, p);
      return q;
    },
    or: (expr: string) => {
      consultasOr.push(`${tabla}: ${expr}`);
      throw new Error(`.or() no permitido en el código corregido (${tabla}: ${expr})`);
    },
    order: () => q,
    limit: (n: number) => ((limite = n), q),
    insert: (v: any) => ((op = "insert"), (payload = v), q),
    upsert: (v: any) => ((op = "upsert"), (payload = v), q),
    update: (v: any) => ((op = "update"), (payload = v), q),
    delete: () => ((op = "delete"), q),
    maybeSingle: async () => {
      const r = filas();
      if (r.length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows" } };
      return { data: r[0] ?? null, error: null };
    },
    single: async () => {
      const r = filas();
      return r.length === 1 ? { data: r[0], error: null } : { data: null, error: { message: "no single" } };
    },
    then: (ok: any, ko: any) => {
      try {
        if (op === "insert" || op === "upsert") {
          const lista = Array.isArray(payload) ? payload : [payload];
          if (tabla === "user_roles" && simulacion.fallaEscrituraRoles) {
            return Promise.resolve({ data: null, error: { code: "08006", message: "connection failure" } }).then(ok, ko);
          }
          const invalido =
            tabla === "user_roles" && simulacion.enumAppRole
              ? lista.find((f) => !simulacion.enumAppRole!.includes(f.role))
              : undefined;
          if (invalido) {
            return Promise.resolve({
              data: null,
              error: { code: "22P02", message: `invalid input value for enum app_role: "${invalido.role}"` },
            }).then(ok, ko);
          }
          for (const f of lista) {
            const dup =
              tabla === "user_roles" &&
              (db[tabla] ??= []).some(
                (r) => r.user_id === f.user_id && r.colegio_id === f.colegio_id && r.role === f.role,
              );
            if (dup && op === "insert") {
              return Promise.resolve({ data: null, error: { message: "duplicate key value" } }).then(ok, ko);
            }
            if (!dup) (db[tabla] ??= []).push({ id: `n-${Math.random()}`, ...f });
          }
          return Promise.resolve({ data: null, error: null }).then(ok, ko);
        }
        if (op === "update") {
          for (const r of filas()) Object.assign(r, payload);
          return Promise.resolve({ data: null, error: null }).then(ok, ko);
        }
        if (op === "delete") {
          const fuera = new Set(filas());
          db[tabla] = db[tabla].filter((r) => !fuera.has(r));
          return Promise.resolve({ data: null, error: null }).then(ok, ko);
        }
        let r = filas();
        if (limite != null) r = r.slice(0, limite);
        return Promise.resolve({ data: r, error: null }).then(ok, ko);
      } catch (e) {
        return Promise.reject(e).then(ok, ko);
      }
    },
  };
  return q;
}

const fakeAdmin = {
  from: (t: string) => consulta(t),
  auth: {
    admin: {
      getUserById: async (id: string) => {
        const u = Object.values(usuarios).find((x) => x.id === id);
        return u
          ? { data: { user: { id: u.id, email: u.email, email_confirmed_at: u.confirmado ? "x" : null } }, error: null }
          : { data: { user: null }, error: { message: "no existe" } };
      },
      listUsers: async () => ({
        data: { users: Object.values(usuarios).map((u) => ({ id: u.id, email: u.email })) },
        error: null,
      }),
      createUser: async (a: { email: string }) => {
        const id = `u-nuevo-${Object.keys(usuarios).length}`;
        usuarios[a.email] = { id, email: a.email, confirmado: false };
        return { data: { user: { id } }, error: null };
      },
    },
    resend: async () => ({ error: null }),
  },
};

mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeAdmin }));
// uidFromToken valida el token con Supabase Auth: en la prueba, el token «tok-<uid>» identifica a <uid>.
mock.module("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getClaims: async (t: string) =>
        t.startsWith("tok-")
          ? { data: { claims: { sub: t.slice(4) } }, error: null }
          : { data: null, error: { message: "token inválido" } },
    },
  }),
}));
mock.module("@/lib/docentes.server", () => ({
  findUserByEmail: async (email: string) => usuarios[email.trim().toLowerCase()]?.id ?? null,
  requireColegioAdmin: async () => {},
}));

const C = await import("../src/lib/correo-exacto.ts");
const S = await import("../src/lib/apoderados.server.ts");
const V = await import("../src/lib/vinculo-correo.server.ts");
const T = await import("../src/lib/tenant.server.ts");

const A = "col-a";
const B = "col-b";
function usuario(id: string, email: string) {
  usuarios[email.toLowerCase()] = { id, email, confirmado: true };
}

beforeEach(() => {
  simulacion.enumAppRole = null;
  simulacion.fallaEscrituraRoles = false;
  for (const k of Object.keys(db)) delete db[k];
  for (const k of Object.keys(usuarios)) delete usuarios[k];
  consultasOr.length = 0;

  db.cursos = [
    { id: "cur-a", nombre: "4° Básico A", nivel: "4B", colegio_id: A },
    { id: "cur-b", nombre: "4° Básico B", nivel: "4B", colegio_id: B },
  ];
  db.alumnos = [
    // Hijo de maria (por matrícula aprobada)
    { id: "al-maria", nombres: "Tomás", apellidos: "Rojas", rut: "11111111-1", numero_lista: 1, curso_id: "cur-a", colegio_id: A, apoderado: "María Soto - maria@gmail.com - +56 9 1111 1111" },
    // Hija de maria.perez (solo por campo libre)
    { id: "al-mperez", nombres: "Ana", apellidos: "Pérez", rut: "22222222-2", numero_lista: 2, curso_id: "cur-a", colegio_id: A, apoderado: "maria.perez@outlook.com" },
    // Hermano del hijo de maria, matrícula con suplente en mayúsculas
    { id: "al-hermano", nombres: "Pedro", apellidos: "Rojas", rut: "33333333-3", numero_lista: 3, curso_id: "cur-a", colegio_id: A, apoderado: null },
    // Estudiante de otro colegio con el mismo correo de apoderado
    { id: "al-otro-colegio", nombres: "Luis", apellidos: "Mora", rut: "44444444-4", numero_lista: 1, curso_id: "cur-b", colegio_id: B, apoderado: "maria@gmail.com" },
    // Estudiante con postulación rechazada
    { id: "al-rechazado", nombres: "Sara", apellidos: "Díaz", rut: "55555555-5", numero_lista: 4, curso_id: "cur-a", colegio_id: A, apoderado: null },
  ];
  db.matriculas = [
    { id: "m1", colegio_id: A, estado: "aprobada", alumno_id: "al-maria", apoderado_titular_email: "maria@gmail.com", apoderado_suplente_email: null, estudiante_rut: "11.111.111-1", apoderado_titular_nombres: "María", apoderado_titular_apellidos: "Soto", curso_asignado_id: "cur-a", created_at: "2026-01-01" },
    { id: "m2", colegio_id: A, estado: "aprobada", alumno_id: "al-hermano", apoderado_titular_email: "papa@x.cl", apoderado_suplente_email: "MARIA@Gmail.com ", estudiante_rut: "33.333.333-3", apoderado_titular_nombres: "Juan", apoderado_titular_apellidos: "Rojas", curso_asignado_id: "cur-a", created_at: "2026-01-02" },
    { id: "m3", colegio_id: A, estado: "rechazada", alumno_id: "al-rechazado", apoderado_titular_email: "intruso@x.cl", apoderado_suplente_email: null, estudiante_rut: "55.555.555-5", apoderado_titular_nombres: "X", apoderado_titular_apellidos: "Y", curso_asignado_id: "cur-a", created_at: "2026-01-03" },
    // Matrícula manipulada: colegio A pero alumno de B
    { id: "m4", colegio_id: A, estado: "aprobada", alumno_id: "al-otro-colegio", apoderado_titular_email: "cruzado@x.cl", apoderado_suplente_email: null, estudiante_rut: "44.444.444-4", apoderado_titular_nombres: "C", apoderado_titular_apellidos: "Z", curso_asignado_id: "cur-a", created_at: "2026-01-04" },
    // Postulación en revisión (aún sin acceso a datos)
    { id: "m5", colegio_id: A, estado: "en_revision", alumno_id: "al-rechazado", apoderado_titular_email: "pendiente@x.cl", apoderado_suplente_email: null, estudiante_rut: "55.555.555-5", apoderado_titular_nombres: "P", apoderado_titular_apellidos: "Q", curso_asignado_id: "cur-a", created_at: "2026-01-05" },
  ];
  db.profiles = [];
  db.user_roles = [];
  db.asistencias = [{ alumno_id: "al-maria", fecha: "2026-03-01", estado: "presente" }, { alumno_id: "al-otro-colegio", fecha: "2026-03-01", estado: "ausente" }];
  db.calificaciones = [{ alumno_id: "al-maria", asignatura_id: "x", nota: 6.5, fecha: "2026-04-01", ponderacion: 1 }, { alumno_id: "al-otro-colegio", asignatura_id: "x", nota: 3.1, fecha: "2026-04-01", ponderacion: 1 }];
  db.asignaturas = [];
  db.atrasos = [];
  db.anotaciones = [];
  db.intranet_publicaciones = [
    { id: "pub-a", colegio_id: A, activo: true, titulo: "A" },
    { id: "pub-b", colegio_id: B, activo: true, titulo: "B" },
  ];
  db.intranet_documentos = [
    { id: "doc-a", colegio_id: A, titulo: "A" },
    { id: "doc-b", colegio_id: B, titulo: "B" },
  ];
  db.colegios = [
    { id: A, slug: "colegio-a", nombre: "Colegio A", activo: true, logo_url: null, color_primario: null },
    { id: B, slug: "colegio-b", nombre: "Colegio B", activo: true, logo_url: null, color_primario: null },
  ];
  db.invitaciones = [];
  db.docentes = [
    { id: "d1", colegio_id: A, user_id: null, invited_email: "maria.perez@outlook.com", nombre: "María Pérez", ficha: null },
    { id: "d2", colegio_id: A, user_id: "u-dueno", invited_email: null, nombre: "Ana Lagos", ficha: { email: "ana.lagos@outlook.com" } },
    { id: "d3", colegio_id: B, user_id: null, invited_email: null, nombre: "Rosa Vera", ficha: { email: "rosa@b.cl" } },
  ];
});

const ids = (l: { id: string }[]) => l.map((x) => x.id).sort();

describe("Comparación exacta de correos (correo-exacto.ts)", () => {
  it("normaliza y compara solo correos completos e idénticos", () => {
    expect(C.normalizarCorreo("  MARIA@Gmail.COM ")).toBe("maria@gmail.com");
    expect(C.mismoCorreo("maria@gmail.com", "MARIA@gmail.com")).toBe(true);
    expect(C.mismoCorreo("maria@gmail.com", "ia@gmail.com")).toBe(false);
    expect(C.mismoCorreo(null, null)).toBe(false);
    expect(C.mismoCorreo("", "")).toBe(false);
    expect(C.normalizarCorreo("a@b.cl,c@d.cl")).toBeNull();
  });
  it("escapa los comodines de LIKE", () => {
    expect(C.patronIgualdad("a_b%c\\d@x.cl")).toBe("a\\_b\\%c\\\\d@x.cl");
    expect(likeARegex(C.patronIgualdad("maria_perez@outlook.com")).test("maria.perez@outlook.com")).toBe(false);
    expect(likeARegex(C.patronIgualdad("maria_perez@outlook.com")).test("MARIA_PEREZ@outlook.com")).toBe(true);
  });
  it("extrae correos de un texto libre sin aceptar subcadenas", () => {
    expect(C.correosEnTexto("María Soto - maria@gmail.com - +56 9")).toEqual(["maria@gmail.com"]);
    expect(C.correosEnTexto("Juan <JUAN@X.CL>; ana@y.cl.")).toEqual(["juan@x.cl", "ana@y.cl"]);
    expect(C.textoContieneCorreo("María Soto - maria@gmail.com", "ia@gmail.com")).toBe(false);
    expect(C.textoContieneCorreo("María Soto - maria@gmail.com", "maria@gmail.com")).toBe(true);
  });
  it("la base simulada reproduce la vulnerabilidad original (subcadena con %)", () => {
    expect(likeARegex("%ia@gmail.com%").test("María Soto - maria@gmail.com")).toBe(true);
  });
});

describe("Aislamiento familiar — getApoderadoAlumnosImpl", () => {
  it("el apoderado legítimo ve a sus hijos (titular, suplente en mayúsculas)", async () => {
    usuario("u-maria", "maria@gmail.com");
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria", A))).toEqual(["al-hermano", "al-maria"]);
  });
  it("un correo contenido en otro (ia@ dentro de maria@) no ve a nadie", async () => {
    usuario("u-ia", "ia@gmail.com");
    expect(await S.getApoderadoAlumnosImpl("u-ia", A)).toEqual([]);
    expect(await S.getApoderadoAlumnosImpl("u-ia")).toEqual([]);
  });
  it("un guion bajo no actúa como comodín (maria_perez vs maria.perez)", async () => {
    usuario("u-x", "maria_perez@outlook.com");
    expect(await S.getApoderadoAlumnosImpl("u-x", A)).toEqual([]);
    usuario("u-mp", "maria.perez@outlook.com");
    expect(ids(await S.getApoderadoAlumnosImpl("u-mp", A))).toEqual(["al-mperez"]);
  });
  it("correos con % o * no se expanden a otros", async () => {
    usuario("u-pct", "%@gmail.com");
    usuario("u-ast", "*@gmail.com");
    usuario("u-pct2", "%");
    expect(await S.getApoderadoAlumnosImpl("u-pct", A)).toEqual([]);
    expect(await S.getApoderadoAlumnosImpl("u-ast", A)).toEqual([]);
    expect(await S.getApoderadoAlumnosImpl("u-pct2", A)).toEqual([]);
  });
  it("solo matrículas aprobadas acreditan la relación", async () => {
    usuario("u-int", "intruso@x.cl");
    usuario("u-pend", "pendiente@x.cl");
    expect(await S.getApoderadoAlumnosImpl("u-int", A)).toEqual([]);
    expect(await S.getApoderadoAlumnosImpl("u-pend", A)).toEqual([]);
  });
  it("una matrícula de A que apunta a un estudiante de B no lo expone", async () => {
    usuario("u-cruz", "cruzado@x.cl");
    expect(await S.getApoderadoAlumnosImpl("u-cruz", A)).toEqual([]);
  });
  it("los resultados se limitan al colegio pedido", async () => {
    usuario("u-maria", "maria@gmail.com");
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria", B))).toEqual(["al-otro-colegio"]);
    expect((await S.getApoderadoAlumnosImpl("u-maria", A)).every((p) => p.colegio_id === A)).toBe(true);
  });
  it("sin colegio indicado usa el del perfil", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: B });
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria"))).toEqual(["al-otro-colegio"]);
  });
});

describe("Manipulación de identificadores — ficha del estudiante", () => {
  it("el apoderado legítimo obtiene la ficha de su hijo", async () => {
    usuario("u-maria", "maria@gmail.com");
    const f = await S.getFichaAlumnoApoderadoImpl("u-maria", "al-maria", A);
    expect(f.califs.map((c: any) => c.nota)).toEqual([6.5]);
  });
  it("otro apoderado no obtiene la ficha cambiando el alumnoId", async () => {
    usuario("u-ia", "ia@gmail.com");
    usuario("u-mp", "maria.perez@outlook.com");
    await expect(S.getFichaAlumnoApoderadoImpl("u-ia", "al-maria", A)).rejects.toThrow(/autorización/);
    await expect(S.getFichaAlumnoApoderadoImpl("u-mp", "al-maria", A)).rejects.toThrow(/autorización/);
    await expect(S.getFichaAlumnoApoderadoImpl("u-mp", "al-maria")).rejects.toThrow(/autorización/);
  });
  it("personal del colegio A no lee un estudiante de B indicando colegio A", async () => {
    usuario("u-doc-a", "docente@a.cl");
    db.user_roles.push({ user_id: "u-doc-a", colegio_id: A, role: "docente" });
    await expect(S.getFichaAlumnoApoderadoImpl("u-doc-a", "al-otro-colegio", A)).rejects.toThrow(/autorización/);
    await expect(S.getFichaAlumnoApoderadoImpl("u-doc-a", "al-otro-colegio")).rejects.toThrow(/autorización/);
    await expect(S.assertApoderadoOwnsAlumno("u-doc-a", "al-otro-colegio", A)).rejects.toThrow(/autorización/);
  });
  it("personal con varios roles en el colegio sigue teniendo acceso (sin error de maybeSingle)", async () => {
    usuario("u-utp", "utp@a.cl");
    db.user_roles.push({ user_id: "u-utp", colegio_id: A, role: "utp" }, { user_id: "u-utp", colegio_id: A, role: "docente" });
    const f = await S.getFichaAlumnoApoderadoImpl("u-utp", "al-maria", A);
    expect(f.asis.length).toBe(1);
  });
  it("un identificador inexistente se rechaza", async () => {
    usuario("u-maria", "maria@gmail.com");
    await expect(S.getFichaAlumnoApoderadoImpl("u-maria", "no-existe", A)).rejects.toThrow();
  });
});

describe("Manipulación de identificadores — intranet", () => {
  it("un usuario sin relación con el colegio indicado no lee su intranet", async () => {
    usuario("u-ia", "ia@gmail.com");
    db.user_roles.push({ user_id: "u-ia", colegio_id: B, role: "apoderado" });
    expect(await S.getIntranetPublicacionesSecureImpl("u-ia", A)).toEqual([]);
    expect(await S.getIntranetDocumentosSecureImpl("u-ia", A)).toEqual([]);
    expect(ids(await S.getIntranetPublicacionesSecureImpl("u-ia", B))).toEqual(["pub-b"]);
  });
  it("un perfil apuntando a un colegio ajeno no abre su intranet", async () => {
    usuario("u-ia", "ia@gmail.com");
    db.profiles.push({ user_id: "u-ia", colegio_id: A });
    expect(await S.getIntranetPublicacionesSecureImpl("u-ia")).toEqual([]);
  });
  it("apoderado con correo exacto y superadmin sí la leen", async () => {
    usuario("u-maria", "maria@gmail.com");
    usuario("u-sa", "sa@plataforma.cl");
    db.user_roles.push({ user_id: "u-sa", colegio_id: null, role: "superadmin" });
    expect(ids(await S.getIntranetPublicacionesSecureImpl("u-maria", A))).toEqual(["pub-a"]);
    expect(ids(await S.getIntranetDocumentosSecureImpl("u-sa", B))).toEqual(["doc-b"]);
  });
});

describe("Activación y vínculo de cuentas de apoderado", () => {
  it("un correo contenido en otro no puede activar cuenta con el RUT del estudiante", async () => {
    const r = await S.loginOrActivateApoderadoImpl("ia@gmail.com", "A111111111");
    expect(r.status).toBe("unregistered_email");
    expect(db.user_roles.length).toBe(0);
  });
  it("guion bajo y comodines tampoco activan cuentas ajenas", async () => {
    for (const e of ["maria_perez@outlook.com", "%@gmail.com", "*@gmail.com"]) {
      const r = await S.loginOrActivateApoderadoImpl(e, "A222222222");
      expect(r.status).toBe("unregistered_email");
    }
  });
  it("una matrícula rechazada no habilita la activación", async () => {
    const r = await S.loginOrActivateApoderadoImpl("intruso@x.cl", "A555555555");
    expect(r.status).toBe("unregistered_email");
  });
  it("el apoderado legítimo activa su cuenta (también con mayúsculas)", async () => {
    const r = await S.loginOrActivateApoderadoImpl("Maria@Gmail.com", "A111111111");
    expect(r.status).toBe("activation_sent");
    expect(db.user_roles.map((x) => [x.colegio_id, x.role])).toEqual([[A, "apoderado"]]);
  });
  it("ensureApoderadoLinked no asigna colegio por coincidencia parcial", async () => {
    usuario("u-ia", "ia@gmail.com");
    db.profiles.push({ user_id: "u-ia", colegio_id: null });
    const r = await S.ensureApoderadoLinkedImpl("u-ia");
    expect(r.colegioId).toBeNull();
    expect(db.user_roles.length).toBe(0);
    expect(db.profiles[0].colegio_id).toBeNull();
  });
  it("ensureApoderadoLinked asigna el rol institucional apoderado (no viewer)", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: null });
    const r = await S.ensureApoderadoLinkedImpl("u-maria");
    expect(r.colegioId).toBe(A);
    expect(db.user_roles.map((x) => [x.user_id, x.colegio_id, x.role])).toEqual([["u-maria", A, "apoderado"]]);
    expect(db.profiles[0].colegio_id).toBe(A);
  });
  it("ensureApoderadoLinked no modifica cuentas existentes con rol viewer", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.user_roles.push({ user_id: "u-maria", colegio_id: A, role: "viewer" });
    const r = await S.ensureApoderadoLinkedImpl("u-maria");
    expect(r.colegioId).toBe(A);
    expect(db.user_roles.map((x) => x.role)).toEqual(["viewer"]);
  });
  it("ensureApoderadoLinked funciona con varios roles existentes", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.user_roles.push({ user_id: "u-maria", colegio_id: A, role: "apoderado" }, { user_id: "u-maria", colegio_id: B, role: "apoderado" });
    const r = await S.ensureApoderadoLinkedImpl("u-maria");
    expect([A, B]).toContain(r.colegioId);
    expect(db.user_roles.length).toBe(2);
  });
});

describe("Vínculo de docentes por correo exacto (vinculo-correo.server.ts)", () => {
  it("solo coincide el correo exacto de invitación o ficha", async () => {
    expect(ids(await V.docentesConCorreo(fakeAdmin as any, "maria.perez@outlook.com", A))).toEqual(["d1"]);
    expect(await V.docentesConCorreo(fakeAdmin as any, "maria_perez@outlook.com", A)).toEqual([]);
    expect(await V.docentesConCorreo(fakeAdmin as any, "ana_lagos@outlook.com", null)).toEqual([]);
    expect(await V.docentesConCorreo(fakeAdmin as any, "%@outlook.com", null)).toEqual([]);
    expect(ids(await V.docentesConCorreo(fakeAdmin as any, "ROSA@b.cl", null))).toEqual(["d3"]);
  });
  it("esApoderadoDelColegio exige correo exacto y matrícula no excluida", async () => {
    expect(await V.esApoderadoDelColegio(fakeAdmin as any, "maria@gmail.com", A)).toBe(true);
    expect(await V.esApoderadoDelColegio(fakeAdmin as any, "ia@gmail.com", A)).toBe(false);
    expect(await V.esApoderadoDelColegio(fakeAdmin as any, "intruso@x.cl", A)).toBe(false);
    expect(await V.esApoderadoDelColegio(fakeAdmin as any, "pendiente@x.cl", A)).toBe(true);
  });
});

const roles = (uid: string) =>
  db.user_roles.filter((r) => r.user_id === uid).map((r) => `${r.colegio_id}:${r.role}`).sort();

describe("Selección de establecimiento — validateAndSetActiveColegioImpl", () => {
  it("un correo contenido en otro no obtiene rol en el colegio", async () => {
    usuario("u-ia", "ia@gmail.com");
    db.profiles.push({ user_id: "u-ia", colegio_id: null });
    await expect(T.validateAndSetActiveColegioImpl("tok-u-ia", "colegio-a")).rejects.toThrow(/No perteneces/);
    expect(roles("u-ia")).toEqual([]);
    expect(db.profiles[0].colegio_id).toBeNull();
  });
  it("el apoderado con correo exacto recibe el rol apoderado (nunca viewer)", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: null });
    const c = await T.validateAndSetActiveColegioImpl("tok-u-maria", "colegio-a");
    expect(c.id).toBe(A);
    expect(roles("u-maria")).toEqual([`${A}:apoderado`]);
    expect(db.profiles[0].colegio_id).toBe(A);
  });
  it("una matrícula rechazada no da rol", async () => {
    usuario("u-int", "intruso@x.cl");
    await expect(T.validateAndSetActiveColegioImpl("tok-u-int", "colegio-a")).rejects.toThrow(/No perteneces/);
    expect(roles("u-int")).toEqual([]);
  });
  it("guion bajo no toma la ficha de un docente invitado", async () => {
    usuario("u-x", "maria_perez@outlook.com");
    await expect(T.validateAndSetActiveColegioImpl("tok-u-x", "colegio-a")).rejects.toThrow(/No perteneces/);
    expect(db.docentes.find((d) => d.id === "d1")!.user_id).toBeNull();
    expect(roles("u-x")).toEqual([]);
  });
  it("el docente invitado con correo exacto queda vinculado como docente", async () => {
    usuario("u-mp", "maria.perez@outlook.com");
    await T.validateAndSetActiveColegioImpl("tok-u-mp", "colegio-a");
    const d1 = db.docentes.find((d) => d.id === "d1")!;
    expect(d1.user_id).toBe("u-mp");
    expect(d1.invited_email).toBeNull();
    expect(roles("u-mp")).toEqual([`${A}:docente`]);
  });
  it("una ficha de docente ya vinculada a otra cuenta no se reasigna", async () => {
    usuario("u-ana2", "ana.lagos@outlook.com");
    await expect(T.validateAndSetActiveColegioImpl("tok-u-ana2", "colegio-a")).rejects.toThrow(/No perteneces/);
    expect(db.docentes.find((d) => d.id === "d2")!.user_id).toBe("u-dueno");
    expect(roles("u-ana2")).toEqual([]);
  });
  it("un miembro de B no se autoasigna A ni cambia su perfil a A", async () => {
    usuario("u-b", "persona@b.cl");
    db.user_roles.push({ user_id: "u-b", colegio_id: B, role: "docente" });
    db.profiles.push({ user_id: "u-b", colegio_id: B });
    await expect(T.validateAndSetActiveColegioImpl("tok-u-b", "colegio-a")).rejects.toThrow(/No perteneces/);
    expect(roles("u-b")).toEqual([`${B}:docente`]);
    expect(db.profiles[0].colegio_id).toBe(B);
  });
  // La función de servidor ya rechaza slugs fuera de [a-zA-Z0-9_-] (sin % ni *); aquí se prueba
  // el guion bajo, que sí pasa ese validador y antes actuaba como comodín.
  it("un slug con guion bajo no resuelve otro colegio", async () => {
    usuario("u-maria", "maria@gmail.com");
    for (const slug of ["colegio-_", "colegio_a", "_olegio-a"]) {
      await expect(T.validateAndSetActiveColegioImpl("tok-u-maria", slug)).rejects.toThrow(/no encontrado/);
      expect(await T.getColegioBySlugImpl(slug)).toBeNull();
    }
    expect(roles("u-maria")).toEqual([]);
  });
  it("un token inválido se rechaza sin tocar datos", async () => {
    await expect(T.validateAndSetActiveColegioImpl("falso", "colegio-a")).rejects.toThrow(/autenticado/);
    expect(db.user_roles.length).toBe(0);
  });
});

describe("Invitaciones entre colegios", () => {
  const futuro = "2099-01-01T00:00:00.000Z";
  it("aceptar una invitación exige el mismo correo exacto", async () => {
    usuario("u-ia", "ia@gmail.com");
    db.invitaciones.push({ id: "i1", token: "t1", email: "maria@gmail.com", role: "docente", colegio_id: A, expires_at: futuro, accepted_at: null });
    await expect(T.acceptInvitacionImpl({ token: "t1", accessToken: "tok-u-ia" })).rejects.toThrow(/otro correo/);
    expect(roles("u-ia")).toEqual([]);
    expect(db.invitaciones[0].accepted_at).toBeNull();
  });
  it("aceptar vincula solo fichas del colegio de la invitación y sin cuenta", async () => {
    usuario("u-rosa", "rosa@b.cl");
    db.docentes.push({ id: "d4", colegio_id: A, user_id: "u-otro", invited_email: null, nombre: "Rosa (A, ya vinculada)", ficha: { email: "rosa@b.cl" } });
    db.invitaciones.push({ id: "i2", token: "t2", email: "ROSA@b.cl", role: "docente", colegio_id: A, expires_at: futuro, accepted_at: null });
    const r = await T.acceptInvitacionImpl({ token: "t2", accessToken: "tok-u-rosa" });
    expect(r.slug).toBe("colegio-a");
    expect(roles("u-rosa")).toEqual([`${A}:docente`]);
    expect(db.docentes.find((d) => d.id === "d3")!.user_id).toBeNull(); // ficha de B: no se toca
    expect(db.docentes.find((d) => d.id === "d4")!.user_id).toBe("u-otro"); // ya vinculada: no se reasigna
  });
  it("linkPendingInvitations ignora invitaciones que solo coinciden por comodín", async () => {
    usuario("u-axb", "axb@x.cl");
    db.invitaciones.push({ id: "i3", token: "t3", email: "a_b@x.cl", role: "admin", colegio_id: A, expires_at: futuro, accepted_at: null });
    db.invitaciones.push({ id: "i4", token: "t4", email: "%@x.cl", role: "admin", colegio_id: B, expires_at: futuro, accepted_at: null });
    expect(await T.linkPendingInvitationsImpl("tok-u-axb")).toEqual([]);
    expect(roles("u-axb")).toEqual([]);
  });
  it("linkPendingInvitations aplica solo las invitaciones exactas y vigentes, cada una en su colegio", async () => {
    usuario("u-ab", "a_b@x.cl");
    db.invitaciones.push({ id: "i5", token: "t5", email: "a_b@x.cl", role: "utp", colegio_id: A, expires_at: futuro, accepted_at: null });
    db.invitaciones.push({ id: "i6", token: "t6", email: "a_b@x.cl", role: "admin", colegio_id: B, expires_at: "2000-01-01T00:00:00.000Z", accepted_at: null });
    await T.linkPendingInvitationsImpl("tok-u-ab");
    expect(roles("u-ab")).toEqual([`${A}:utp`]);
  });
  it("linkPendingInvitations no reasigna fichas de docente vinculadas a otra cuenta", async () => {
    usuario("u-ana2", "ana.lagos@outlook.com");
    const r = await T.linkPendingInvitationsImpl("tok-u-ana2");
    expect(r).toEqual([]);
    expect(db.docentes.find((d) => d.id === "d2")!.user_id).toBe("u-dueno");
    expect(roles("u-ana2")).toEqual([]);
  });
  it("linkPendingInvitations vincula una ficha sin cuenta con correo exacto", async () => {
    usuario("u-rosa", "rosa@b.cl");
    const r = await T.linkPendingInvitationsImpl("tok-u-rosa");
    expect(r).toEqual([{ colegio_id: B, role: "docente" }]);
    expect(db.docentes.find((d) => d.id === "d3")!.user_id).toBe("u-rosa");
  });
  it("linkPendingInvitations con guion bajo no toma fichas ajenas", async () => {
    usuario("u-x", "maria_perez@outlook.com");
    expect(await T.linkPendingInvitationsImpl("tok-u-x")).toEqual([]);
    expect(db.docentes.find((d) => d.id === "d1")!.user_id).toBeNull();
  });
});

// ── Estructura actual de producción: app_role SIN «apoderado» ───────────────────────────────────
describe("Producción sin rol apoderado — todos los caminos de vinculación de familias", () => {
  const errores: string[] = [];
  const errorOriginal = console.error;
  beforeEach(() => {
    simulacion.enumAppRole = ENUM_PRODUCCION;
    errores.length = 0;
    console.error = (...a: unknown[]) => void errores.push(a.map(String).join(" "));
  });
  const restaurar = () => (console.error = errorOriginal);
  afterEach(restaurar);
  const sinViewer = () => expect(db.user_roles.filter((r) => r.role === "viewer")).toEqual([]);

  it("la base simulada rechaza «apoderado» igual que producción", async () => {
    const r: any = await fakeAdmin.from("user_roles").insert({ user_id: "u", colegio_id: A, role: "apoderado" });
    expect(r.error?.code).toBe("22P02");
    const ok: any = await fakeAdmin.from("user_roles").insert({ user_id: "u", colegio_id: A, role: "docente" });
    expect(ok.error).toBeNull();
    restaurar();
  });

  it("activación (titular): crea la cuenta pendiente sin rol inexistente ni viewer", async () => {
    const r = await S.loginOrActivateApoderadoImpl("maria@gmail.com", "A111111111");
    expect(r.status).toBe("activation_sent");
    expect(db.user_roles).toEqual([]);
    sinViewer();
    expect(db.profiles.find((p) => p.email === "maria@gmail.com")?.colegio_id).toBe(A);
    restaurar();
  });

  it("activación (correo solo en la ficha del estudiante)", async () => {
    const r = await S.loginOrActivateApoderadoImpl("maria.perez@outlook.com", "A222222222");
    expect(r.status).toBe("activation_sent");
    expect(db.user_roles).toEqual([]);
    restaurar();
  });

  it("vínculo tras iniciar sesión (ensureApoderadoLinked): no falla, no asigna viewer y deja registro del error", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: null });
    const r = await S.ensureApoderadoLinkedImpl("u-maria");
    expect(r).toEqual({ colegioId: A, role: "apoderado" });
    expect(db.user_roles).toEqual([]);
    sinViewer();
    expect(db.profiles[0].colegio_id).toBe(A);
    expect(errores.some((e) => e.includes("apoderado"))).toBe(true);
    // Un segundo ingreso se comporta igual (idempotente)
    expect((await S.ensureApoderadoLinkedImpl("u-maria")).colegioId).toBe(A);
    sinViewer();
    restaurar();
  });

  it("selección de colegio (validateAndSetActiveColegio): la familia entra aunque el rol no se pueda asignar", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: null });
    const c1 = await T.validateAndSetActiveColegioImpl("tok-u-maria", "colegio-a");
    expect(c1.id).toBe(A);
    const c2 = await T.validateAndSetActiveColegioImpl("tok-u-maria", "colegio-a");
    expect(c2.id).toBe(A);
    expect(db.user_roles).toEqual([]);
    sinViewer();
    expect(db.profiles[0].colegio_id).toBe(A);
    restaurar();
  });

  it("selección de colegio con correo solo en la ficha y como suplente", async () => {
    usuario("u-mp", "maria.perez@outlook.com");
    usuario("u-papa", "papa@x.cl");
    db.docentes = db.docentes.filter((d) => d.id !== "d1"); // sin ficha docente con ese correo
    expect((await T.validateAndSetActiveColegioImpl("tok-u-mp", "colegio-a")).id).toBe(A);
    expect((await T.validateAndSetActiveColegioImpl("tok-u-papa", "colegio-a")).id).toBe(A);
    expect(db.user_roles).toEqual([]);
    restaurar();
  });

  it("el portal funciona sin rol: estudiantes, ficha e intranet", async () => {
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: A });
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria"))).toEqual(["al-hermano", "al-maria"]);
    const f = await S.getFichaAlumnoApoderadoImpl("u-maria", "al-maria");
    expect(f.califs.map((c: any) => c.nota)).toEqual([6.5]);
    expect(ids(await S.getIntranetPublicacionesSecureImpl("u-maria"))).toEqual(["pub-a"]);
    expect(ids(await S.getIntranetDocumentosSecureImpl("u-maria"))).toEqual(["doc-a"]);
    restaurar();
  });

  it("sin rol, el aislamiento se mantiene: no ve otros estudiantes ni la intranet de otro colegio", async () => {
    usuario("u-ia", "ia@gmail.com");
    usuario("u-maria", "maria@gmail.com");
    await expect(S.getFichaAlumnoApoderadoImpl("u-ia", "al-maria", A)).rejects.toThrow(/autorización/);
    expect(await S.getIntranetPublicacionesSecureImpl("u-ia", A)).toEqual([]);
    // maria tiene relación en A y en B (ficha), pero solo con su propio estudiante en cada colegio
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria", B))).toEqual(["al-otro-colegio"]);
    await expect(S.getFichaAlumnoApoderadoImpl("u-maria", "al-mperez", A)).rejects.toThrow(/autorización/);
    restaurar();
  });

  it("el docente invitado sigue recibiendo su rol (docente sí existe en el enum)", async () => {
    usuario("u-mp", "maria.perez@outlook.com");
    await T.validateAndSetActiveColegioImpl("tok-u-mp", "colegio-a");
    expect(roles("u-mp")).toEqual([`${A}:docente`]);
    restaurar();
  });

  it("ningún camino de familia asigna viewer (recorrido completo, varias familias)", async () => {
    usuario("u-maria", "maria@gmail.com");
    usuario("u-papa", "papa@x.cl");
    usuario("u-ia", "ia@gmail.com");
    for (const [uid, email] of [["u-maria", "maria@gmail.com"], ["u-papa", "papa@x.cl"], ["u-ia", "ia@gmail.com"]]) {
      db.profiles.push({ user_id: uid, colegio_id: null });
      await S.ensureApoderadoLinkedImpl(uid);
      await T.validateAndSetActiveColegioImpl(`tok-${uid}`, "colegio-a").catch(() => {});
      await T.linkPendingInvitationsImpl(`tok-${uid}`);
      await S.loginOrActivateApoderadoImpl(email, "A111111111");
      await S.getApoderadoAlumnosImpl(uid, A);
    }
    sinViewer();
    expect(db.user_roles).toEqual([]);
    restaurar();
  });

  it("un fallo genérico al escribir roles tampoco impide el portal", async () => {
    simulacion.enumAppRole = null;
    simulacion.fallaEscrituraRoles = true;
    usuario("u-maria", "maria@gmail.com");
    db.profiles.push({ user_id: "u-maria", colegio_id: null });
    expect((await S.ensureApoderadoLinkedImpl("u-maria")).colegioId).toBe(A);
    expect((await T.validateAndSetActiveColegioImpl("tok-u-maria", "colegio-a")).id).toBe(A);
    expect((await S.loginOrActivateApoderadoImpl("papa@x.cl", "A333333333")).status).toBe("activation_sent");
    expect(ids(await S.getApoderadoAlumnosImpl("u-maria", A))).toEqual(["al-hermano", "al-maria"]);
    expect(db.user_roles).toEqual([]);
    restaurar();
  });
});

describe("Revisión estática del código", () => {
  const archivos: string[] = [];
  const recorrer = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) recorrer(p);
      else if (/\.(ts|tsx)$/.test(n) && !p.includes("integrations/supabase/types")) archivos.push(p);
    }
  };
  recorrer(join(import.meta.dir, "..", "src"));
  const PENDIENTES = new Set<string>();
  const hallazgos = (re: RegExp) =>
    archivos
      .filter((f) => re.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(f.indexOf("src/")))
      .filter((f) => !PENDIENTES.has(f));

  it("no quedan filtros .or() armados con correos", () => {
    expect(hallazgos(/\.or\(`[^`]*(email|correo)[^`]*\$\{/)).toEqual([]);
  });
  it("no quedan búsquedas por subcadena de correo ni vínculo por nombre", () => {
    expect(hallazgos(/ilike\("apoderado",\s*`%\$\{/)).toEqual([]);
    expect(hallazgos(/ilike\("nombre",\s*fullName\)/)).toEqual([]);
  });
  it("ilike sobre columnas de correo siempre usa patronIgualdad/patronContiene", () => {
    const re = /(?:ilike\(\s*"(?:[a-z_]*email)"|"ficha->>email",\s*"ilike")\s*,\s*(?![\s]|patron)/;
    expect(hallazgos(re)).toEqual([]);
  });
});
