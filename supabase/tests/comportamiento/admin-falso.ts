/* eslint-disable @typescript-eslint/no-explicit-any -- doble de prueba del cliente Supabase */
// Sustituto en memoria de @/lib/supabase-admin-estricto.server para pruebas de comportamiento.
// Implementa solo lo que usan los módulos bajo prueba y registra cada llamada.
export class ConfiguracionServidorError extends Error {}
export const errorDeConfiguracion = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));
type Fila = Record<string, any>;
export const estado = {
  tablas: {} as Record<string, Fila[]>,
  usuarios: {} as Record<string, string>, // token -> user id
  rpc: {} as Record<string, (args: any) => any>,
  llamadas: [] as { tipo: string; detalle: any }[],
  fallarInsercionAccesos: false,
};
export type AdminEstricto = any;
function consulta(tabla: string) {
  const filtros: [string, any][] = [];
  let op: "select" | "update" | "insert" = "select";
  let valores: Fila | null = null;
  const q: any = {
    select: () => q,
    eq: (c: string, v: any) => (filtros.push([c, v]), q),
    update: (v: Fila) => ((op = "update"), (valores = v), q),
    insert: (v: Fila) => {
      estado.llamadas.push({ tipo: "insert:" + tabla, detalle: v });
      if (tabla === "documento_accesos" && estado.fallarInsercionAccesos)
        return Promise.resolve({ error: { message: "fallo" } });
      (estado.tablas[tabla] ??= []).push(v);
      return Promise.resolve({ error: null });
    },
    maybeSingle: () => Promise.resolve({ data: filas()[0] ?? null, error: null }),
    then: (res: any, rej: any) => {
      if (op === "update") {
        filas().forEach((f) => Object.assign(f, valores));
        estado.llamadas.push({ tipo: "update:" + tabla, detalle: valores });
        return Promise.resolve({ error: null }).then(res, rej);
      }
      return Promise.resolve({ data: filas(), error: null }).then(res, rej);
    },
  };
  const filas = () =>
    (estado.tablas[tabla] ?? []).filter((f) => filtros.every(([c, v]) => f[c] === v));
  return q;
}
const cliente = {
  auth: {
    getUser: async (t: string) =>
      estado.usuarios[t]
        ? { data: { user: { id: estado.usuarios[t] } }, error: null }
        : { data: null, error: { message: "jwt" } },
  },
  from: consulta,
  rpc: async (n: string, a: any) => {
    estado.llamadas.push({ tipo: "rpc:" + n, detalle: a });
    const f = estado.rpc[n];
    return f ? { data: f(a), error: null } : { data: null, error: { message: "sin rpc" } };
  },
  storage: {
    from: (b: string) => ({
      createSignedUrl: async (ruta: string, ttl: number, o: any) => {
        estado.llamadas.push({ tipo: "firmar", detalle: { b, ruta, ttl, o } });
        return { data: { signedUrl: `https://firmada/${ruta}?ttl=${ttl}` }, error: null };
      },
      createSignedUploadUrl: async (ruta: string, o?: any) => {
        estado.llamadas.push({ tipo: "firmar_subida", detalle: { b, ruta, o } });
        return { data: { token: "tok", path: ruta }, error: null };
      },
      move: async () => ({ error: { message: "Object not found", statusCode: "404" } }),
      download: async () => ({ data: null, error: { message: "no" } }),
    }),
  },
};
export const getSupabaseAdminEstricto = () => cliente;
