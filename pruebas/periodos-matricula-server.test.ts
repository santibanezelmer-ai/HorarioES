import { describe, it, expect, beforeEach, mock } from "bun:test";

// Estado en memoria que simula Supabase Admin Estricto para probar periodos-matricula.server.ts
const db = {
  users: {} as Record<string, string>, // token -> userId
  profiles: [] as { user_id: string; colegio_id: string | null }[],
  user_roles: [] as { id: string; user_id: string; colegio_id: string | null; role: string }[],
  colegios: [] as { id: string; slug: string; nombre: string; activo: boolean }[],
  periodos_matricula: [] as Record<string, any>[],
  matriculas: [] as { id: string; colegio_id: string; periodo_id: string }[],
  modoPortal: "activo" as "activo" | "mantenimiento",
  rpcAtomicaActiva: true,
};

function makeQuery(tabla: keyof typeof db) {
  const filters: Array<(r: any) => boolean> = [];
  let op: "select" | "insert" | "update" | "delete" = "select";
  let payload: any = null;
  let headCount = false;

  const applyFilters = () => ((db[tabla] as any[]) ?? []).filter((r) => filters.every((f) => f(r)));

  const q: any = {
    select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
      if (opts?.head && opts?.count === "exact") headCount = true;
      return q;
    },
    eq: (col: string, val: any) => (filters.push((r) => r[col] === val), q),
    neq: (col: string, val: any) => (filters.push((r) => r[col] !== val), q),
    is: (col: string, val: any) => (filters.push((r) => r[col] === val), q),
    in: (col: string, vals: any[]) => (filters.push((r) => vals.includes(r[col])), q),
    order: () => q,
    limit: () => q,
    update: (vals: any) => ((op = "update"), (payload = vals), q),
    insert: (vals: any) => ((op = "insert"), (payload = vals), q),
    delete: () => ((op = "delete"), q),
    maybeSingle: async () => {
      const rows = applyFilters();
      return { data: rows[0] ?? null, error: null };
    },
    single: async () => {
      if (op === "insert") {
        const row = { id: "per-new-" + Math.random().toString(16).slice(2, 8), created_at: new Date().toISOString(), ...payload };
        (db[tabla] as any[]).push(row);
        return { data: row, error: null };
      }
      if (op === "update") {
        const rows = applyFilters();
        if (!rows.length) return { data: null, error: { code: "PGRST116", message: "No rows" } };
        Object.assign(rows[0], payload);
        return { data: rows[0], error: null };
      }
      const rows = applyFilters();
      return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: "PGRST116", message: "No rows" } };
    },
    then: (resolve: any, reject: any) => {
      try {
        if (op === "update") {
          for (const r of applyFilters()) Object.assign(r, payload);
          return Promise.resolve({ error: null }).then(resolve, reject);
        }
        if (op === "delete") {
          const toDelete = new Set(applyFilters());
          (db as any)[tabla] = (db[tabla] as any[]).filter((r) => !toDelete.has(r));
          return Promise.resolve({ error: null }).then(resolve, reject);
        }
        const rows = applyFilters();
        if (headCount) return Promise.resolve({ count: rows.length, error: null }).then(resolve, reject);
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      } catch (err) {
        return Promise.reject(err).then(resolve, reject);
      }
    },
  };
  return q;
}

const fakeAdmin = {
  auth: {
    getUser: async (token: string) =>
      db.users[token]
        ? { data: { user: { id: db.users[token] } }, error: null }
        : { data: { user: null }, error: { message: "revoked" } },
  },
  from: (t: string) => makeQuery(t as keyof typeof db),
  rpc: async (name: string, args: any) => {
    if (!db.rpcAtomicaActiva) {
      return { data: null, error: { code: "42883", message: "function does not exist" } };
    }
    if (name === "activar_periodo_matricula_atomico") {
      const target = db.periodos_matricula.find(
        (p) => p.id === args.p_periodo_id && p.colegio_id === args.p_colegio_id
      );
      if (!target) return { data: null, error: { message: "No existe en este establecimiento" } };
      if (args.p_activo) {
        for (const p of db.periodos_matricula) {
          if (p.colegio_id === args.p_colegio_id && p.id !== args.p_periodo_id) p.activo = false;
        }
      }
      target.activo = args.p_activo;
      return { data: target, error: null };
    }
    return { data: null, error: { code: "42883", message: "function does not exist" } };
  },
};

mock.module("@tanstack/react-start/server", () => ({
  setResponseStatus: () => {},
}));

mock.module("@/lib/supabase-admin-estricto.server", () => ({
  getSupabaseAdminEstricto: () => fakeAdmin,
  errorDeConfiguracion: (e: unknown) => e,
  ConfiguracionServidorError: class extends Error {},
}));

mock.module("@/lib/portal-matricula.server", () => ({
  estadoPortalMatriculaImpl: async () => ({
    modo: db.modoPortal,
    mensaje: db.modoPortal === "mantenimiento" ? "Mantenimiento programado" : null,
    documentosEnLinea: true,
  }),
}));

const {
  getPeriodosMatriculaImpl,
  savePeriodoMatriculaImpl,
  togglePeriodoMatriculaImpl,
  deletePeriodoMatriculaImpl,
} = await import("../src/lib/periodos-matricula.server.ts");

describe("Períodos de Matrícula — Seguridad y Lógica de Servidor", () => {
  beforeEach(() => {
    db.users = {
      "tok-admin-a": "u-admin-a",
      "tok-docente-a": "u-docente-a",
      "tok-apoderado-a": "u-apod-a",
    };
    db.profiles = [
      { user_id: "u-admin-a", colegio_id: "col-a" },
      { user_id: "u-docente-a", colegio_id: "col-a" },
      { user_id: "u-apod-a", colegio_id: "col-a" },
    ];
    db.user_roles = [
      { id: "r1", user_id: "u-admin-a", colegio_id: "col-a", role: "admin" },
      { id: "r2", user_id: "u-docente-a", colegio_id: "col-a", role: "docente" },
      { id: "r3", user_id: "u-apod-a", colegio_id: "col-a", role: "apoderado" },
    ];
    db.colegios = [
      { id: "col-a", slug: "porvenir", nombre: "Colegio Porvenir", activo: true },
      { id: "col-b", slug: "otro", nombre: "Otro Colegio", activo: true },
    ];
    db.periodos_matricula = [
      {
        id: "per-a-1",
        colegio_id: "col-a",
        anio: 2026,
        nombre: "Admisión 2026",
        fecha_inicio: "2026-01-01",
        fecha_fin: "2026-12-31",
        activo: true,
        instrucciones: null,
        requiere_documentos: false,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "per-a-2",
        colegio_id: "col-a",
        anio: 2027,
        nombre: "Admisión 2027",
        fecha_inicio: "2026-12-01",
        fecha_fin: "2027-03-31",
        activo: false,
        instrucciones: null,
        requiere_documentos: false,
        created_at: "2026-11-01T00:00:00Z",
        updated_at: "2026-11-01T00:00:00Z",
      },
      {
        id: "per-b-1",
        colegio_id: "col-b",
        anio: 2026,
        nombre: "Período Colegio B",
        fecha_inicio: "2026-01-01",
        fecha_fin: null,
        activo: true,
        instrucciones: null,
        requiere_documentos: false,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];
    db.matriculas = [{ id: "mat-1", colegio_id: "col-a", periodo_id: "per-a-1" }];
    db.modoPortal = "activo";
    db.rpcAtomicaActiva = true;
  });

  it("rechaza sesión inválida o revocada", async () => {
    await expect(getPeriodosMatriculaImpl("tok-invalido")).rejects.toThrow("Sesión expirada");
  });

  it("rechaza lectura a usuarios sin rol de personal (ej. apoderado)", async () => {
    await expect(getPeriodosMatriculaImpl("tok-apoderado-a")).rejects.toThrow("No tienes permisos");
  });

  it("permite lectura a docente con canManage=false y bloquea escritura", async () => {
    const res = await getPeriodosMatriculaImpl("tok-docente-a");
    expect(res.canManage).toBe(false);
    expect(res.periodos.every((p) => p.colegio_id === "col-a")).toBe(true);
    await expect(togglePeriodoMatriculaImpl("tok-docente-a", "per-a-2", true)).rejects.toThrow(
      "Solo Administración o Dirección"
    );
  });

  it("refleja modo mantenimiento global en estadoRealPortal para el admin", async () => {
    db.modoPortal = "mantenimiento";
    const res = await getPeriodosMatriculaImpl("tok-admin-a");
    expect(res.modoPortal).toBe("mantenimiento");
    expect(res.estadoRealPortal).toBe("mantenimiento");
  });

  it("aislamiento multi-tenant: intentar activar un periodoId de otro colegio falla SIN desactivar el período propio", async () => {
    await expect(togglePeriodoMatriculaImpl("tok-admin-a", "per-b-1", true)).rejects.toThrow(
      "no existe en este establecimiento"
    );
    // Verificar que Colegio B no se tocó Y Colegio A conserva per-a-1 activo
    expect(db.periodos_matricula.find((p) => p.id === "per-b-1")?.activo).toBe(true);
    expect(db.periodos_matricula.find((p) => p.id === "per-a-1")?.activo).toBe(true);
  });

  it("activar un período con RPC atómica deja estrictamente 1 período activo incluso ante llamadas concurrentes", async () => {
    await Promise.all([
      togglePeriodoMatriculaImpl("tok-admin-a", "per-a-1", true),
      togglePeriodoMatriculaImpl("tok-admin-a", "per-a-2", true),
    ]);
    const activosColA = db.periodos_matricula.filter((p) => p.colegio_id === "col-a" && p.activo);
    expect(activosColA.length).toBe(1);
  });

  it("rechaza fechas imposibles (2026-02-31) y fechas invertidas en savePeriodoMatriculaImpl", async () => {
    await expect(
      savePeriodoMatriculaImpl("tok-admin-a", {
        anio: 2027,
        nombre: "Inválido",
        fecha_inicio: "2026-02-31",
        activo: false,
      })
    ).rejects.toThrow("fecha válida");

    await expect(
      savePeriodoMatriculaImpl("tok-admin-a", {
        anio: 2027,
        nombre: "Invertido",
        fecha_inicio: "2026-12-20",
        fecha_fin: "2026-12-10",
        activo: false,
      })
    ).rejects.toThrow("igual o posterior");
  });

  it("impide eliminar períodos con matrículas asociadas y permite eliminar períodos vacíos", async () => {
    await expect(deletePeriodoMatriculaImpl("tok-admin-a", "per-a-1")).rejects.toThrow(
      "tiene 1 matrícula(s)"
    );
    const res = await deletePeriodoMatriculaImpl("tok-admin-a", "per-a-2");
    expect(res.ok).toBe(true);
    expect(db.periodos_matricula.find((p) => p.id === "per-a-2")).toBeUndefined();
  });

  it("diferencia violación UNIQUE (colegio_id, anio) con mensaje claro y sin desactivar el período activo", async () => {
    await expect(
      savePeriodoMatriculaImpl("tok-admin-a", {
        anio: 2026,
        nombre: "Otro 2026 duplicado",
        fecha_inicio: "2026-03-01",
        activo: true,
      })
    ).rejects.toThrow("Ya existe un período de matrícula para el año 2026");

    // El período activo existente permanece intacto
    expect(db.periodos_matricula.find((p) => p.id === "per-a-1")?.activo).toBe(true);
  });
});
