// Prueba de equivalencia de public.resumen_alertas_convivencia frente al cálculo anterior.
// Requiere un PostgreSQL LOCAL y desechable (nunca Supabase): crea una base nueva en cada ejecución,
// aplica pruebas/sql/entorno-alertas.sql y la migración tal cual, y siembra datos ficticios.
// Uso:
//   PGTEST_HOST=<socket o host> PGTEST_PORT=55432 node pruebas/construir.mjs "$PWD" \
//     pruebas/alertas-convivencia.test.ts /tmp/ac.cjs && node /tmp/ac.cjs
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  contarAlertasConvivencia,
  MIN_REGISTROS_ASISTENCIA,
  type ResumenAlertas,
} from "@/lib/alertas-convivencia";

const HOST = process.env.PGTEST_HOST;
const PORT = process.env.PGTEST_PORT ?? "5432";
if (!HOST) {
  console.log("OMITIDA: define PGTEST_HOST/PGTEST_PORT de un PostgreSQL local desechable.");
  process.exit(0);
}
const BASE = "alertas_prueba";
const RAIZ = process.cwd();
const MIGRACION = join(RAIZ, "supabase/migrations/20261202120000_resumen_alertas_convivencia.sql");

function psql(sql: string, db = BASE): string {
  return execFileSync(
    "psql",
    [
      "-h",
      HOST!,
      "-p",
      PORT,
      "-U",
      "postgres",
      "-d",
      db,
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-At",
      "-c",
      sql,
    ],
    {
      encoding: "utf8",
    },
  ).trim();
}
function psqlArchivo(ruta: string) {
  execFileSync(
    "psql",
    [
      "-h",
      HOST!,
      "-p",
      PORT,
      "-U",
      "postgres",
      "-d",
      BASE,
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      ruta,
    ],
    { encoding: "utf8" },
  );
}
/** Ejecuta como usuario autenticado (rol authenticated + sub del JWT), como lo haría PostgREST. */
function comoUsuario(sub: string | null, sql: string, rol = "authenticated"): string {
  const claim = sub ? `set local request.jwt.claim.sub = '${sub}';` : "";
  return psql(`begin; set local role ${rol}; ${claim} ${sql}; commit;`);
}

let fallos = 0;
const caso = (nombre: string, ok: boolean, detalle = "") => {
  if (!ok) fallos++;
  console.log(`${ok ? "PASS" : "FAIL"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};
const igual = (a: ResumenAlertas, b: ResumenAlertas) => JSON.stringify(a) === JSON.stringify(b);
const fila = (json: string): ResumenAlertas => {
  const r = JSON.parse(json);
  return {
    estudiantesEnRiesgo: r.estudiantes_en_riesgo,
    estudiantesCriticos: r.estudiantes_criticos,
    atrasosReiterados: r.atrasos_reiterados,
    retirosFrecuentes: r.retiros_frecuentes,
  };
};

// ── Base nueva, entorno mínimo y migración tal cual ────────────────────────────────────────
psql(`drop database if exists ${BASE}`, "postgres");
psql(`create database ${BASE}`, "postgres");
psqlArchivo(join(RAIZ, "pruebas/sql/entorno-alertas.sql"));
psqlArchivo(MIGRACION);
caso("La migración se aplica sin errores sobre el entorno mínimo", true);

// ── Datos ficticios deterministas (> 1.000 registros por tabla en el colegio A) ─────────────
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const UA = "11111111-0000-4000-8000-0000000000a1"; // usuario del colegio A
const UB = "22222222-0000-4000-8000-0000000000b2"; // usuario del colegio B
const UC = "33333333-0000-4000-8000-0000000000c3"; // usuario sin colegio
psql(`
  select setseed(0.42);
  insert into public.profiles values ('${UA}', '${A}'), ('${UB}', '${B}'), ('${UC}', null);
  -- Estudiantes: tasa de asistencia propia por estudiante
  create temp table est as
    select c.colegio, c.colegio::text || '-' || g as clave,
           (md5(c.colegio::text || g)::uuid) as alumno_id, 0.55 + random() * 0.45 as tasa
    from (values ('${A}'::uuid, 400), ('${B}'::uuid, 150)) c(colegio, n), generate_series(1, c.n) g;
  -- 22 días hábiles en la ventana de 30 días
  insert into public.asistencias (colegio_id, alumno_id, fecha, estado)
    select e.colegio, e.alumno_id, current_date - d,
           case when random() < e.tasa then 'presente'
                else (array['ausente','atrasado','justificado'])[1 + floor(random() * 3)::int] end::public.asistencia_estado
    from est e, generate_series(1, 22) d;
  -- 20 estudiantes del colegio A con solo 3 registros (bajo el mínimo de 5)
  insert into public.asistencias (colegio_id, alumno_id, fecha, estado)
    select '${A}', md5('pocos' || g)::uuid, current_date - d, 'ausente'
    from generate_series(1, 20) g, generate_series(1, 3) d;
  -- Registros antiguos (fuera de la ventana): no deben contar
  insert into public.asistencias (colegio_id, alumno_id, fecha, estado)
    select e.colegio, e.alumno_id, current_date - 45, 'ausente' from est e where e.colegio = '${A}';
  -- Atrasos y retiros con distribución desigual entre estudiantes (pocos estudiantes concentran muchos)
  create temp table ids as select colegio, array_agg(alumno_id order by clave) as a, count(*)::int as n from est group by colegio;
  insert into public.atrasos (colegio_id, alumno_id, fecha)
    select i.colegio, i.a[1 + floor(power(random(), 3) * i.n)::int], current_date - floor(random() * 29)::int
    from ids i, generate_series(1, 1500) g where i.colegio = '${A}';
  insert into public.retiros (colegio_id, alumno_id, fecha)
    select i.colegio, i.a[1 + floor(power(random(), 3) * i.n)::int], current_date - floor(random() * 29)::int
    from ids i, generate_series(1, 1200) g where i.colegio = '${A}';
  insert into public.atrasos (colegio_id, alumno_id, fecha)
    select i.colegio, i.a[1 + floor(random() * i.n)::int], current_date - floor(random() * 29)::int
    from ids i, generate_series(1, 300) g where i.colegio = '${B}';
  insert into public.retiros (colegio_id, alumno_id, fecha)
    select i.colegio, i.a[1 + floor(random() * i.n)::int], current_date - floor(random() * 29)::int
    from ids i, generate_series(1, 200) g where i.colegio = '${B}';
  analyze;
`);
const DESDE = psql(`select (current_date - 30)::text`);
const UMBRALES = {
  asistencia_min_pct: 85,
  riesgo_critico_pct: 75,
  atrasos_alerta: 3,
  retiros_alerta: 2,
}; // valores por defecto del colegio
const llamada = (colegio: string, u = UMBRALES) =>
  `select row_to_json(r) from public.resumen_alertas_convivencia('${colegio}', '${DESDE}', ${u.asistencia_min_pct}, ${u.riesgo_critico_pct}, ${u.atrasos_alerta}, ${u.retiros_alerta}) r`;

const filas = (sql: string) =>
  JSON.parse(psql(`select coalesce(json_agg(t), '[]') from (${sql}) t`));
function referencia(colegio: string, limite = "") {
  const asis = filas(
    `select alumno_id::text, estado::text from public.asistencias where colegio_id = '${colegio}' and fecha >= '${DESDE}' ${limite}`,
  );
  const atr = filas(
    `select alumno_id::text from public.atrasos where colegio_id = '${colegio}' and fecha >= '${DESDE}' ${limite}`,
  );
  const ret = filas(
    `select alumno_id::text from public.retiros where colegio_id = '${colegio}' and fecha >= '${DESDE}' ${limite}`,
  );
  return { asis, atr, ret, r: contarAlertasConvivencia(asis, atr, ret, UMBRALES) };
}

// ── 1. Volumen > 1.000 registros ─────────────────────────────────────────────────────────────
const refA = referencia(A);
caso(
  "Colegio A supera 1.000 registros en las tres tablas (ventana de 30 días)",
  refA.asis.length > 1000 && refA.atr.length > 1000 && refA.ret.length > 1000,
  `asistencias=${refA.asis.length}, atrasos=${refA.atr.length}, retiros=${refA.ret.length}`,
);

// ── 2. Función = cálculo anterior con TODOS los datos ────────────────────────────────────────
const fnA = fila(comoUsuario(UA, llamada(A)));
caso(
  "Colegio A: función idéntica al cálculo anterior sobre el 100 % de los datos",
  igual(fnA, refA.r),
  `función ${JSON.stringify(fnA)} · referencia ${JSON.stringify(refA.r)}`,
);
const refB = referencia(B);
const fnB = fila(comoUsuario(UB, llamada(B)));
caso(
  "Colegio B: función idéntica al cálculo anterior",
  igual(fnB, refB.r),
  `función ${JSON.stringify(fnB)} · referencia ${JSON.stringify(refB.r)}`,
);

// ── 3. Comportamiento anterior en producción (truncado a 1.000 filas por PostgREST) ──────────
const truncado = referencia(A, "limit 1000");
caso(
  "Antes: el cálculo con 1.000 filas difiere del real (problema corregido)",
  !igual(truncado.r, refA.r),
  `con 1.000 filas ${JSON.stringify(truncado.r)} · real ${JSON.stringify(refA.r)}`,
);

// ── 4. Aislamiento entre colegios (RLS con SECURITY INVOKER) ─────────────────────────────────
const ceros = {
  estudiantesEnRiesgo: 0,
  estudiantesCriticos: 0,
  atrasosReiterados: 0,
  retirosFrecuentes: 0,
};
caso(
  "Usuario de A pidiendo el colegio B: solo ceros",
  igual(fila(comoUsuario(UA, llamada(B))), ceros),
);
caso(
  "Usuario de B pidiendo el colegio A: solo ceros",
  igual(fila(comoUsuario(UB, llamada(A))), ceros),
);
caso("Usuario sin colegio: solo ceros", igual(fila(comoUsuario(UC, llamada(A))), ceros));
caso(
  "Sin usuario (sin sub en el JWT): solo ceros",
  igual(fila(comoUsuario(null, llamada(A))), ceros),
);

// ── 5. Permisos de ejecución ─────────────────────────────────────────────────────────────────
let anonDenegado = false;
try {
  comoUsuario(null, llamada(A), "anon");
} catch (e) {
  anonDenegado = /permission denied/i.test(String((e as { stderr?: string }).stderr ?? e));
}
caso("anon no puede ejecutar la función", anonDenegado);
const privs = psql(
  `select coalesce(string_agg(grantee || ':' || privilege_type, ',' order by grantee), '') from information_schema.routine_privileges where routine_name = 'resumen_alertas_convivencia'`,
);
caso(
  "EXECUTE solo para authenticated (y el dueño)",
  /authenticated:EXECUTE/.test(privs) && !/anon:|PUBLIC:/.test(privs),
  privs,
);

// ── 6. Propiedades de la función ─────────────────────────────────────────────────────────────
const cat = psql(
  `select prosecdef::text || '|' || provolatile::text || '|' || coalesce(array_to_string(proconfig, ';'), '') from pg_proc where proname = 'resumen_alertas_convivencia'`,
);
const [secdef, vol, conf] = cat.split("|");
caso("SECURITY INVOKER (no definer)", secdef === "false", `prosecdef=${secdef}`);
caso("STABLE (solo lectura)", vol === "s", `provolatile=${vol}`);
caso("search_path fijo y vacío", /search_path=""/.test(conf), conf);
const escritura = psql(
  `select count(*) from pg_proc where proname = 'resumen_alertas_convivencia' and prosrc ~* '\\m(insert|update|delete|truncate|alter|drop|grant)\\M'`,
);
caso("El cuerpo no contiene sentencias de escritura", escritura === "0");

// ── 7. Casos límite de coma flotante: 400 escenarios aleatorios, función = JavaScript ────────
let semilla = 20261202;
const azar = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
const escenarios: Array<{
  id: string;
  t: number;
  p: number;
  min: number;
  crit: number;
  atr: number;
  ret: number;
  nAtr: number;
  nRet: number;
}> = [];
for (let k = 0; k < 400; k++) {
  const t = MIN_REGISTROS_ASISTENCIA - 1 + Math.floor(azar() * 40); // incluye t = 4 (bajo el mínimo)
  const p = Math.floor(azar() * (t + 1));
  const exacto = (p / t) * 100; // umbral exactamente en el valor que calcula JavaScript
  const opciones = [
    exacto,
    exacto + 1e-9,
    exacto - 1e-9,
    85,
    75,
    80.95238095238095,
    66.66666666666667,
    Math.round(azar() * 10000) / 100,
  ];
  const min = opciones[Math.floor(azar() * opciones.length)];
  const crit = opciones[Math.floor(azar() * opciones.length)];
  const nAtr = Math.floor(azar() * 6),
    nRet = Math.floor(azar() * 6);
  const atr = [nAtr, nAtr + 0.5, nAtr - 0.5, 3, 2.5][Math.floor(azar() * 5)];
  const ret = [nRet, nRet + 0.5, nRet - 0.5, 2, 1.5][Math.floor(azar() * 5)];
  escenarios.push({
    id: `cccccccc-0000-4000-8000-${String(k).padStart(12, "0")}`,
    t,
    p,
    min,
    crit,
    atr,
    ret,
    nAtr,
    nRet,
  });
}
const valores = escenarios
  .map((e) => `('${e.id}'::uuid, ${e.t}, ${e.p}, ${e.nAtr}, ${e.nRet})`)
  .join(",");
psql(`
  create temp table esc(colegio uuid, t int, p int, natr int, nret int) on commit drop;
  insert into esc values ${valores};
  insert into public.asistencias (colegio_id, alumno_id, fecha, estado)
    select e.colegio, md5(e.colegio::text)::uuid, current_date - (g % 29), case when g <= e.p then 'presente' else 'ausente' end::public.asistencia_estado
    from esc e, generate_series(1, e.t) g;
  insert into public.atrasos (colegio_id, alumno_id, fecha) select e.colegio, md5(e.colegio::text)::uuid, current_date - g from esc e, generate_series(1, e.natr) g;
  insert into public.retiros (colegio_id, alumno_id, fecha) select e.colegio, md5(e.colegio::text)::uuid, current_date - g from esc e, generate_series(1, e.nret) g;
`);
const consultas = escenarios
  .map(
    (e) =>
      `select '${e.id}' as id, r.* from public.resumen_alertas_convivencia('${e.id}', current_date - 30, ${String(e.min)}::float8, ${String(e.crit)}::float8, ${String(e.atr)}::float8, ${String(e.ret)}::float8) r`,
  )
  .join(" union all ");
const sqlRes: Array<Record<string, number | string>> = JSON.parse(
  psql(`select json_agg(x) from (${consultas}) x`),
);
let distintos = 0;
for (const e of escenarios) {
  const asis = Array.from({ length: e.t }, (_, i) => ({
    alumno_id: "x",
    estado: i < e.p ? "presente" : "ausente",
  }));
  const atrasos = Array.from({ length: e.nAtr }, () => ({ alumno_id: "x" }));
  const retiros = Array.from({ length: e.nRet }, () => ({ alumno_id: "x" }));
  const js = contarAlertasConvivencia(asis, atrasos, retiros, {
    asistencia_min_pct: e.min,
    riesgo_critico_pct: e.crit,
    atrasos_alerta: e.atr,
    retiros_alerta: e.ret,
  });
  const s = sqlRes.find((r) => r.id === e.id)!;
  const sq = {
    estudiantesEnRiesgo: s.estudiantes_en_riesgo,
    estudiantesCriticos: s.estudiantes_criticos,
    atrasosReiterados: s.atrasos_reiterados,
    retirosFrecuentes: s.retiros_frecuentes,
  };
  if (!igual(js as ResumenAlertas, sq as ResumenAlertas)) {
    distintos++;
    if (distintos <= 3)
      console.log("  diferencia:", JSON.stringify(e), JSON.stringify(js), JSON.stringify(sq));
  }
}
caso(
  "400 casos límite (umbral exacto, ±1e-9, decimales, bajo el mínimo): función = JavaScript",
  distintos === 0,
  `${distintos} diferencias`,
);

// ── 8. Una sola fila de resultado, sin importar el volumen ───────────────────────────────────
const nFilas = comoUsuario(
  UA,
  `select count(*) from public.resumen_alertas_convivencia('${A}', '${DESDE}', 85, 75, 3, 2)`,
);
caso("La función devuelve una sola fila (no transfiere registros)", nFilas === "1");

psql(`drop database if exists ${BASE}`, "postgres");
console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
process.exit(fallos ? 1 : 0);
