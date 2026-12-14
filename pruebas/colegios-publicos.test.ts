// Selector de colegios de /login (listColegiosPublicosImpl): solo colegios activos de producción,
// solo nombre/slug/logo, orden por nombre y error legible si la base falla. Supabase se simula.
// Uso: bun test ./pruebas/colegios-publicos.test.ts
import { describe, it, expect, beforeEach, mock } from "bun:test";

type Fila = Record<string, unknown>;
let filas: Fila[] = [];
let fallar = false;
const columnasPedidas: string[] = [];

function consulta() {
  return {
    select(cols: string) {
      columnasPedidas.push(cols);
      const campos = cols.split(",").map((c) => c.trim());
      const filtros: [string, unknown][] = [];
      const api = {
        eq(col: string, val: unknown) {
          filtros.push([col, val]);
          return api;
        },
        order(col: string) {
          if (fallar) return Promise.resolve({ data: null, error: { message: "boom" } });
          const data = filas
            .filter((f) => filtros.every(([c, v]) => f[c] === v))
            .sort((a, b) => String(a[col]).localeCompare(String(b[col])))
            .map((f) => Object.fromEntries(campos.map((c) => [c, f[c]])));
          return Promise.resolve({ data, error: null });
        },
      };
      return api;
    },
  };
}

mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: (t: string) => (t === "colegios" ? consulta() : null) },
}));

const { listColegiosPublicosImpl } = await import("@/lib/tenant.server");

beforeEach(() => {
  fallar = false;
  columnasPedidas.length = 0;
  filas = [
    { id: "1", nombre: "Escuela Nuevo Porvenir", slug: "porvenir", logo_url: "l.png", activo: true, tipo: "produccion", owner_id: "u1", config: { secreto: 1 }, color_primario: "#000" },
    { id: "2", nombre: "coelgio", slug: "coelgio", logo_url: null, activo: true, tipo: "prueba", owner_id: "u2", config: {} },
    { id: "3", nombre: "Colegio Demo", slug: "demo", logo_url: null, activo: true, tipo: "demo", owner_id: "u3", config: {} },
    { id: "4", nombre: "Antiguo", slug: "antiguo", logo_url: null, activo: false, tipo: "produccion", owner_id: "u4", config: {} },
    { id: "5", nombre: "Bosque", slug: "bosque", logo_url: null, activo: true, tipo: "produccion", owner_id: "u5", config: {} },
  ];
});

describe("listColegiosPublicosImpl", () => {
  it("solo lista colegios activos de producción, ordenados por nombre", async () => {
    const r = await listColegiosPublicosImpl();
    expect(r.map((c) => c.slug)).toEqual(["bosque", "porvenir"]);
  });

  it("excluye colegios de prueba, demo e inactivos", async () => {
    const slugs = (await listColegiosPublicosImpl()).map((c) => c.slug);
    for (const s of ["coelgio", "demo", "antiguo"]) expect(slugs).not.toContain(s);
  });

  it("devuelve y pide solo nombre, slug y logo (sin id, dueño ni configuración)", async () => {
    const r = await listColegiosPublicosImpl();
    for (const c of r) expect(Object.keys(c).sort()).toEqual(["logo_url", "nombre", "slug"]);
    expect(columnasPedidas).toEqual(["nombre, slug, logo_url"]);
  });

  it("si la base falla, lanza un error legible sin detalles internos", async () => {
    fallar = true;
    await expect(listColegiosPublicosImpl()).rejects.toThrow("No se pudo cargar la lista de colegios.");
  });
});
