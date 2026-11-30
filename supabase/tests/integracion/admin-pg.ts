/* eslint-disable @typescript-eslint/no-explicit-any -- adaptador de pruebas del cliente Supabase */
// Adaptador de PRUEBAS: implementa la parte del cliente Supabase que usa el código de R2, sobre
// una base PostgreSQL LOCAL (socket unix, nunca producción).
//  - rpc(): ejecuta la función SQL real como service_role, igual que PostgREST (SET ROLE +
//    request.jwt.claim.role). Escalares → valor; SETOF/TABLE → arreglo de filas.
//  - from(): select/insert/update mínimos, también como service_role.
//  - storage: emulado sobre storage.objects (identidad real: id, version, metadata) con los
//    bytes en memoria. createSignedUploadUrl entrega un token ligado a UNA ruta; la subida con
//    token no sobrescribe (sin upsert), como el servidor real de Storage.
//  - auth.getUser(): tokens de prueba → usuarios.
import { createHash, randomBytes, randomUUID } from "node:crypto";

type Pg = { query: (q: string, v?: unknown[]) => Promise<{ rows: any[] }> };

export class AdminPg {
  usuarios: Record<string, string> = {};
  bytes = new Map<string, { datos: Uint8Array; mime: string }>(); // por id de objeto
  tokens = new Map<string, string>(); // token → ruta
  llamadas: Array<{ tipo: string; detalle?: any }> = [];
  private firmas = new Map<string, { retset: boolean; args: Record<string, string> }>();
  private cola: Promise<unknown> = Promise.resolve();

  /** pg: conexión para PostgREST (service_role); su: conexión del servidor de Storage. */
  constructor(
    private pg: Pg,
    private su: Pg,
  ) {}

  /** Serializa: una transacción por llamada, como cada petición a PostgREST. */
  private comoServicio<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.cola.then(async () => {
      await this.pg.query("begin");
      try {
        await this.pg.query("set local role service_role");
        await this.pg.query("set local request.jwt.claim.role = 'service_role'");
        const out = await fn();
        await this.pg.query("commit");
        return out;
      } catch (e) {
        await this.pg.query("rollback");
        throw e;
      }
    });
    this.cola = r.catch(() => undefined);
    return r;
  }

  private async firma(nombre: string) {
    const c = this.firmas.get(nombre);
    if (c) return c;
    const { rows } = await this.pg.query(
      `select p.proretset as retset, a.name, format_type(a.t, null) as typ, coalesce(a.m, 'i') as mode
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         left join lateral unnest(p.proargnames, coalesce(p.proallargtypes, p.proargtypes::oid[]),
                                  p.proargmodes) as a(name, t, m) on true
        where n.nspname = 'public' and p.proname = $1`,
      [nombre],
    );
    if (rows.length === 0) throw new Error(`no existe ${nombre}`);
    const args: Record<string, string> = {};
    for (const r of rows) if (r.name && (r.mode === "i" || r.mode === "b")) args[r.name] = r.typ;
    const f = { retset: rows[0].retset as boolean, args };
    this.firmas.set(nombre, f);
    return f;
  }

  async rpc(nombre: string, args: Record<string, unknown> = {}) {
    this.llamadas.push({ tipo: "rpc:" + nombre, detalle: args });
    try {
      const f = await this.firma(nombre);
      const claves = Object.keys(args);
      const vals = claves.map((k) => {
        const v = args[k];
        if (v === null || v === undefined) return null;
        if (f.args[k] === "jsonb" || f.args[k] === "json") return JSON.stringify(v);
        return v;
      });
      const lista = claves.map((k, i) => `${k} => $${i + 1}::${f.args[k] ?? "text"}`).join(", ");
      const data = await this.comoServicio(async () => {
        if (f.retset) {
          const { rows } = await this.pg.query(`select * from public.${nombre}(${lista})`, vals);
          return rows;
        }
        const { rows } = await this.pg.query(`select public.${nombre}(${lista}) as r`, vals);
        return rows[0]?.r ?? null;
      });
      return { data, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  }

  from(tabla: string) {
    const filtros: Array<[string, string, unknown]> = [];
    let columnas = "*";
    let orden = "";
    let limite = "";
    let op: "select" | "insert" | "update" = "select";
    let valores: Record<string, unknown> | null = null;
    const ejecutar = async (uno: boolean) => {
      const v: unknown[] = [];
      const where = filtros
        .map(([c, o, x]) => {
          if (o === "notnull") return `"${c}" is not null`;
          v.push(x);
          return o === "in" ? `"${c}" = any($${v.length})` : `"${c}" ${o} $${v.length}`;
        })
        .join(" and ");
      const w = where ? ` where ${where}` : "";
      try {
        return await this.comoServicio(async () => {
          if (op === "update") {
            const ks = Object.keys(valores!);
            const set = ks.map((k, i) => `"${k}" = $${v.length + i + 1}`).join(", ");
            await this.pg.query(`update public.${tabla} set ${set}${w}`, [
              ...v,
              ...ks.map((k) => valores![k]),
            ]);
            return { data: null, error: null };
          }
          const cols =
            columnas === "*"
              ? "*"
              : columnas
                  .split(",")
                  .map((c) => `"${c.trim()}"`)
                  .join(", ");
          const { rows } = await this.pg.query(
            `select ${cols} from public.${tabla}${w}${orden}${limite}`,
            v,
          );
          return { data: uno ? (rows[0] ?? null) : rows, error: null };
        });
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    };
    const q: any = {
      select: (c = "*") => ((columnas = c), q),
      eq: (c: string, x: unknown) => (filtros.push([c, "=", x]), q),
      neq: (c: string, x: unknown) => (filtros.push([c, "<>", x]), q),
      in: (c: string, x: unknown[]) => (filtros.push([c, "in", x]), q),
      not: (c: string, o: string, x: unknown) => {
        if (o === "is" && x === null) filtros.push([c, "notnull", null]);
        return q;
      },
      order: (c: string, o?: { ascending?: boolean; nullsFirst?: boolean }) => {
        orden = ` order by "${c}" ${o?.ascending === false ? "desc" : "asc"} nulls ${
          o?.nullsFirst ? "first" : "last"
        }`;
        return q;
      },
      limit: (n: number) => ((limite = ` limit ${Number(n)}`), q),
      maybeSingle: () => ejecutar(true),
      update: (x: Record<string, unknown>) => ((op = "update"), (valores = x), q),
      insert: async (x: Record<string, unknown>) => {
        this.llamadas.push({ tipo: "insert:" + tabla, detalle: x });
        try {
          return await this.comoServicio(async () => {
            const ks = Object.keys(x);
            await this.pg.query(
              `insert into public.${tabla} (${ks.map((k) => `"${k}"`).join(", ")}) values (${ks
                .map((_, i) => `$${i + 1}`)
                .join(", ")})`,
              ks.map((k) => x[k]),
            );
            return { error: null };
          });
        } catch (e) {
          return { error: { message: (e as Error).message } };
        }
      },
      then: (res: any, rej: any) => ejecutar(false).then(res, rej),
    };
    return q;
  }

  auth = {
    getUser: async (t: string) =>
      this.usuarios[t]
        ? { data: { user: { id: this.usuarios[t] } }, error: null }
        : { data: { user: null }, error: { message: "invalid JWT" } },
  };

  // ── Storage emulado sobre storage.objects ───────────────────────────────────────────────
  private async objeto(ruta: string) {
    const { rows } = await this.su.query(
      "select id, version, metadata from storage.objects where bucket_id = 'matriculas' and name = $1",
      [ruta],
    );
    return rows[0] ?? null;
  }

  /** Emula uploadToSignedUrl del navegador: solo la ruta del token y sin sobrescribir. */
  async subirConToken(ruta: string, token: string, datos: Uint8Array, mime: string) {
    if (this.tokens.get(token) !== ruta)
      return { error: { statusCode: "403", message: "invalid token" } };
    if (await this.objeto(ruta))
      return { error: { statusCode: "409", message: "The resource already exists" } };
    await this.crearObjeto(ruta, datos, mime);
    return { error: null };
  }

  /** Crea un objeto directamente (para preparar escenarios). */
  async crearObjeto(ruta: string, datos: Uint8Array, mime: string) {
    const id = randomUUID();
    const md5 = createHash("md5").update(datos).digest("hex");
    await this.su.query(
      "insert into storage.objects (id, bucket_id, name, metadata, version) values ($1, 'matriculas', $2, $3, $4)",
      [
        id,
        ruta,
        JSON.stringify({ size: datos.length, mimetype: mime, eTag: `"${md5}"` }),
        randomUUID(),
      ],
    );
    this.bytes.set(id, { datos, mime });
    return id;
  }

  storage = {
    from: (_b: string) => ({
      createSignedUploadUrl: async (ruta: string, opciones?: unknown) => {
        this.llamadas.push({ tipo: "firmar_subida", detalle: { ruta, opciones } });
        const token = randomBytes(16).toString("hex");
        this.tokens.set(token, ruta);
        return {
          data: { signedUrl: `https://storage.test/${token}`, token, path: ruta },
          error: null,
        };
      },
      move: async (desde: string, hasta: string) => {
        if (!(await this.objeto(desde)))
          return { error: { statusCode: "404", message: "Object not found" } };
        if (await this.objeto(hasta))
          return { error: { statusCode: "409", message: "The resource already exists" } };
        await this.su.query(
          "update storage.objects set name = $2 where bucket_id = 'matriculas' and name = $1",
          [desde, hasta],
        );
        return { error: null };
      },
      download: async (ruta: string) => {
        const o = await this.objeto(ruta);
        const b = o ? this.bytes.get(o.id) : undefined;
        if (!o || !b)
          return { data: null, error: { statusCode: "404", message: "Object not found" } };
        return { data: new Blob([b.datos], { type: b.mime }), error: null };
      },
      remove: async (rutas: string[]) => {
        this.llamadas.push({ tipo: "remove", detalle: rutas });
        await this.su.query(
          "delete from storage.objects where bucket_id = 'matriculas' and name = any($1)",
          [rutas],
        );
        return { data: [], error: null };
      },
      list: async (prefijo: string, _o?: unknown) => {
        const base = prefijo ? prefijo.replace(/\/$/, "") + "/" : "";
        const { rows } = await this.su.query(
          "select id, name from storage.objects where bucket_id = 'matriculas' and name like $1",
          [base + "%"],
        );
        const vistos = new Map<string, { name: string; id: string | null }>();
        for (const r of rows) {
          const resto = (r.name as string).slice(base.length);
          const [primero, ...mas] = resto.split("/");
          if (!vistos.has(primero))
            vistos.set(primero, { name: primero, id: mas.length ? null : r.id });
        }
        return { data: [...vistos.values()], error: null };
      },
      createSignedUrl: async (ruta: string, ttl: number) => ({
        data: { signedUrl: `https://storage.test/firmada?${ttl}` + (ruta ? "" : "") },
        error: null,
      }),
    }),
  };
}
