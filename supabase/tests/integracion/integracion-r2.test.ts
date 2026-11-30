/* eslint-disable @typescript-eslint/no-explicit-any -- prueba de integración */
// Prueba de INTEGRACIÓN de R2: el código real de src/ (envío, subida firmada, confirmación,
// seguimiento, secretaría y cron) contra PostgreSQL 16 LOCAL con M1a, aprobar_matricula y M1b
// reales. Nunca se conecta a producción.
// Requisitos: base preparada con supabase/tests/integracion/preparar.sh y el paquete «pg».
// Uso: ver supabase/tests/integracion/ejecutar.sh
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { AdminPg } from "./admin-pg";
import { ConfiguracionServidorError, doble } from "./doble-admin";
import { respuesta } from "./doble-start-server";
import {
  confirmarDocumentosPostulacionImpl,
  consultarSeguimientoImpl,
  enviarPostulacionImpl,
} from "@/lib/matricula-publica.server";
import {
  confirmarDocumentoSecretariaImpl,
  incorporarDocumentoSecretariaImpl,
} from "@/lib/secretaria-documentos.server";
import { ejecutarCronMatriculas } from "@/lib/cron-matriculas.server";
import { errorParaCliente, ServicioNoDisponible } from "@/lib/errores-servidor.server";
import { claveEnvio, claveIp, ipCliente, prefijo64 } from "@/lib/limite-intentos.server";
import {
  EntradaEnvio,
  EntradaSeguimiento,
  fechaNacimientoValida,
  normalizarRut,
} from "@/lib/matricula-publica.shared";

const req = createRequire(process.env.PG_MODULE_DIR + "/");
const { Client } = req("pg");
const SOCKET = process.env.PG_SOCKET ?? "/var/lib/postgresql/m1b_local";
const DB = process.env.PG_DB ?? "r2";

const CA = "aaaaaaaa-0000-0000-0000-000000000001";
const ADM_A = "00000000-0000-0000-0000-00000000000a";
const ADM_B = "00000000-0000-0000-0000-00000000000c";
const SALT = "s".repeat(48);
const CRON = "c".repeat(48);

let fallos = 0;
let total = 0;
function check(c: boolean, m: string, x?: unknown) {
  total++;
  console.log(`${c ? "PASS" : "FAIL"} ${m}${c ? "" : "  " + JSON.stringify(x)?.slice(0, 400)}`);
  if (!c) fallos++;
}
const enc = (s: string) => new TextEncoder().encode(s);
const PDF = (n = 0) => enc("%PDF-1.7\n" + "x".repeat(200 + n));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function cabeceras(ip: string) {
  return new Headers({ "x-real-ip": ip, "x-forwarded-for": "6.6.6.6, " + ip });
}
function datosBase(extra: Record<string, unknown> = {}) {
  return {
    estudiante_nombres: "Ana María",
    estudiante_apellidos: "Pérez Soto",
    estudiante_rut: "12.345.678-5",
    estudiante_fecha_nacimiento: "2015-03-14",
    estudiante_genero: "femenino",
    estudiante_nacionalidad: "Chilena",
    estudiante_direccion: "Calle 1",
    estudiante_comuna: "Santiago",
    estudiante_region: "Región Metropolitana",
    estudiante_vive_con: "Ambos padres",
    prevision_salud: "FONASA",
    es_pie: true,
    diagnostico_pie: "TEA",
    alergias_enfermedades: "Ninguna",
    medicamentos: "",
    curso_postula_id: "aaaaaaaa-2222-0000-0000-000000000001",
    colegio_procedencia: "",
    repite_grado: false,
    prioritario_preferente: false,
    apoderado_titular_nombres: "Juan",
    apoderado_titular_apellidos: "Pérez",
    apoderado_titular_rut: "9.876.543-3",
    apoderado_titular_parentesco: "Padre",
    apoderado_titular_telefono: "+56911111111",
    apoderado_titular_email: "juan@example.com",
    apoderado_titular_direccion: "",
    apoderado_titular_nivel_estudios: "Educación Media Completa",
    apoderado_titular_ocupacion: "",
    apoderado_suplente_nombres: "",
    apoderado_suplente_rut: "",
    apoderado_suplente_telefono: "",
    apoderado_suplente_parentesco: "Madre",
    apoderado_suplente_email: "",
    observaciones_apoderado: "",
    ...extra,
  };
}
function entrada(documentos: any[] = [], extra: Record<string, unknown> = {}, hp = "") {
  return EntradaEnvio.parse({ slug: "a", hp, datos: datosBase(extra), documentos });
}

(async () => {
  const pg = new Client({ host: SOCKET, database: DB, user: "postgres" });
  const su = new Client({ host: SOCKET, database: DB, user: "postgres" });
  await pg.connect();
  await su.connect();
  const sql = async (q: string, v?: unknown[]) => (await su.query(q, v)).rows;
  const admin = new AdminPg(pg, su);
  admin.usuarios = { tA: ADM_A, tB: ADM_B };
  doble.admin = admin;
  process.env.SEGUIMIENTO_SALT = SALT;
  process.env.VERCEL = "1";

  // Estado de partida igual a producción tras M1b
  const [b] = await sql("select public from storage.buckets where id = 'matriculas'");
  check(b.public === false, "partida: bucket privado (M1a + aprobar + M1b aplicadas)");

  console.log("== Validación de entradas (Zod .strict)");
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: { ...datosBase(), colegio_id: CA },
      documentos: [],
    }).success,
    "un campo fuera de la lista blanca (colegio_id) se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({ slug: "a", hp: "", datos: datosBase(), documentos: [], ruta: "x" })
      .success,
    "un campo extra en la raíz (ruta) se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase({ estudiante_fecha_nacimiento: "2016-02-30" }),
      documentos: [],
    }).success,
    "fecha inexistente (2016-02-30) se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase({ apoderado_titular_rut: "12.345.678-9" }),
      documentos: [],
    }).success,
    "RUT con dígito verificador incorrecto se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase(),
      documentos: [
        { tipo: "notas", mime: "application/pdf", tamano: 10, nombre: "a" },
        { tipo: "notas", mime: "application/pdf", tamano: 10, nombre: "b" },
      ],
    }).success,
    "dos documentos del mismo tipo se rechazan",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase(),
      documentos: [{ tipo: "notas", mime: "text/html", tamano: 10, nombre: "a" }],
    }).success,
    "MIME no permitido se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase(),
      documentos: [{ tipo: "notas", mime: "application/pdf", tamano: 10_485_761, nombre: "a" }],
    }).success,
    "más de 10 MB se rechaza",
  );
  check(
    !EntradaEnvio.safeParse({
      slug: "a",
      hp: "",
      datos: datosBase(),
      documentos: [{ tipo: "otro", mime: "application/pdf", tamano: 10, nombre: "a" }],
    }).success,
    "tipo 'otro' no se acepta en el portal público",
  );
  check(
    !EntradaSeguimiento.safeParse({ slug: "a", codigo: "X", rut: "1", extra: 1 }).success,
    "seguimiento: campo extra se rechaza",
  );
  check(
    fechaNacimientoValida("2015-03-14") &&
      !fechaNacimientoValida("2015-13-01") &&
      !fechaNacimientoValida("1980-01-01"),
    "fechas: real dentro de 30 años sí; mes 13 y > 30 años no",
  );

  console.log("== Paridad del RUT con SQL normalizar_rut (2000 casos)");
  const casos: string[] = [];
  for (let i = 0; i < 2000; i++) {
    const cuerpo = String(Math.floor(Math.random() * 30_000_000));
    const dv = "0123456789K"[Math.floor(Math.random() * 11)];
    casos.push(i % 7 === 0 ? `${cuerpo}${dv}x` : i % 11 === 0 ? "1111111-1" : `${cuerpo}-${dv}`);
  }
  const filas = await sql("select x, public.normalizar_rut(x) as n from unnest($1::text[]) x", [
    casos,
  ]);
  const distintos = filas.filter((f: any) => (normalizarRut(f.x) ?? null) !== (f.n ?? null));
  check(
    distintos.length === 0,
    "normalizarRut (TS) coincide con normalizar_rut (SQL) en todos los casos",
    distintos.slice(0, 3),
  );

  console.log("== Claves HMAC e IP");
  check(
    ipCliente(cabeceras("200.1.2.3")) === "200.1.2.3",
    "usa x-real-ip y no el x-forwarded-for falsificado",
  );
  check(
    ipCliente(new Headers({ "x-forwarded-for": "200.1.2.3, 6.6.6.6" })) === "200.1.2.3",
    "sin x-real-ip: primer elemento de x-forwarded-for",
  );
  check(
    ipCliente(new Headers({ "x-real-ip": "no-es-ip" })) === "desconocido",
    "IP inválida → grupo 'desconocido' (nunca sin límite)",
  );
  check(
    prefijo64("2001:db8:abcd:12:1:2:3:4") === prefijo64("2001:db8:abcd:12:ffff::9"),
    "IPv6 agrupada por /64",
  );
  check(
    ipCliente(new Headers({ "x-real-ip": "::ffff:200.1.2.3" })) === "200.1.2.3",
    "IPv4 mapeada en IPv6 se trata como IPv4",
  );
  const h = cabeceras("200.1.2.3");
  check(
    claveIp(h) !== claveEnvio(h) &&
      /^ip:[0-9a-f]{64}$/.test(claveIp(h)) &&
      /^env:[0-9a-f]{64}$/.test(claveEnvio(h)),
    "separación de dominio: la misma IP da claves distintas para seguimiento y envío",
  );
  process.env.VERCEL = "";
  check(
    ipCliente(cabeceras("200.1.2.3")) === "local",
    "fuera de Vercel no se confía en las cabeceras",
  );
  process.env.VERCEL = "1";

  console.log("== Envío sin SEGUIMIENTO_SALT: falla cerrado sin tocar la base");
  process.env.SEGUIMIENTO_SALT = "";
  admin.llamadas = [];
  let err: unknown = null;
  try {
    await enviarPostulacionImpl(cabeceras("10.0.0.1"), entrada());
  } catch (e) {
    err = e;
  }
  check(
    err instanceof ServicioNoDisponible && !admin.llamadas.some((l) => l.tipo.startsWith("rpc:")),
    "sin salt: ServicioNoDisponible antes de cualquier rpc",
    err,
  );
  respuesta.status = null;
  const ec = errorParaCliente(err);
  check(
    respuesta.status === 503 && ec.message === "Servicio temporalmente no disponible",
    "la función de servidor responde HTTP 503 con mensaje genérico",
  );
  err = null;
  try {
    await consultarSeguimientoImpl(cabeceras("10.0.0.1"), "a", "MAT-X", "12.345.678-5");
  } catch (e) {
    err = e;
  }
  check(err instanceof ServicioNoDisponible, "seguimiento sin salt: 503");
  process.env.SEGUIMIENTO_SALT = "corto";
  err = null;
  try {
    await enviarPostulacionImpl(cabeceras("10.0.0.1"), entrada());
  } catch (e) {
    err = e;
  }
  check(err instanceof ServicioNoDisponible, "salt de menos de 32 caracteres: 503");
  process.env.SEGUIMIENTO_SALT = SALT;

  console.log("== Honeypot");
  const antes = (await sql("select count(*)::int n from public.matriculas"))[0].n;
  admin.llamadas = [];
  const hp = await enviarPostulacionImpl(cabeceras("10.0.0.2"), entrada([], {}, "soy-un-bot"));
  const despues = (await sql("select count(*)::int n from public.matriculas"))[0].n;
  check(
    hp.resultado === "ok" && antes === despues && admin.llamadas.length === 0,
    "éxito falso, ninguna consulta ni escritura",
  );

  console.log("== Envío sin documentos");
  admin.llamadas = [];
  const r1 = await enviarPostulacionImpl(cabeceras("10.0.0.3"), entrada());
  check(
    r1.resultado === "ok" &&
      !("id" in r1) &&
      (r1 as any).ticket === null &&
      (r1 as any).seguimiento_en_linea === true,
    "ok, sin id de matrícula en la respuesta, sin ticket, seguimiento disponible",
    r1,
  );
  const datosEnviados = admin.llamadas.find((l) => l.tipo === "rpc:crear_postulacion_publica")!
    .detalle.p_datos;
  const claves = Object.keys(datosEnviados).sort();
  check(
    !claves.some((k) =>
      [
        "colegio_id",
        "estado",
        "numero_matricula",
        "observaciones_internas",
        "periodo_id",
        "revisado_por",
      ].includes(k),
    ),
    "a SQL solo llegan campos de la lista blanca (ni colegio, ni estado, ni notas internas)",
    claves,
  );
  const [m1] = await sql(
    "select colegio_id, estado::text, estudiante_rut, apoderado_titular_rut, diagnostico_pie, estudiante_fecha_nacimiento::text f from public.matriculas where codigo_seguimiento = $1",
    [(r1 as any).codigo_seguimiento],
  );
  check(
    m1 &&
      m1.colegio_id === CA &&
      m1.estado === "solicitada" &&
      m1.estudiante_rut === "12.345.678-5" &&
      m1.apoderado_titular_rut === "9.876.543-3" &&
      m1.diagnostico_pie === "TEA" &&
      m1.f === "2015-03-14",
    "matrícula creada por SQL en el colegio del slug, estado solicitada, RUT con formato, fecha real",
    m1,
  );
  const sinPie = await enviarPostulacionImpl(
    cabeceras("10.0.0.3"),
    entrada([], { es_pie: false, diagnostico_pie: "no debería guardarse" }),
  );
  const [m1b] = await sql(
    "select diagnostico_pie from public.matriculas where codigo_seguimiento = $1",
    [(sinPie as any).codigo_seguimiento],
  );
  check(m1b.diagnostico_pie === null, "sin PIE no se guarda diagnóstico");

  console.log("== Envío con documentos: subida firmada, confirmación y registro");
  const pdf = PDF();
  const docs = [
    { tipo: "nacimiento", mime: "application/pdf", tamano: pdf.length, nombre: "nac.pdf" },
    { tipo: "salud", mime: "image/png", tamano: PNG.length, nombre: "salud.png" },
  ];
  admin.llamadas = [];
  const r2: any = await enviarPostulacionImpl(cabeceras("10.0.0.4"), entrada(docs));
  const firmas = admin.llamadas.filter((l) => l.tipo === "firmar_subida");
  check(
    r2.resultado === "ok" &&
      r2.ticket?.length === 43 &&
      r2.subidas.length === 2 &&
      r2.sin_firma.length === 0,
    "ok con ticket y 2 subidas firmadas",
    r2,
  );
  check(
    firmas.length === 2 &&
      firmas.every((f) => f.detalle.opciones === undefined) &&
      r2.subidas.every((s: any) => s.ruta.startsWith(CA + "/entrantes/")),
    "createSignedUploadUrl sin opciones (sin upsert), rutas generadas por la base en el colegio",
    firmas,
  );
  const sN = r2.subidas.find((s: any) => s.tipo === "nacimiento");
  const sS = r2.subidas.find((s: any) => s.tipo === "salud");
  check(
    (await admin.subirConToken(sN.ruta, sS.token, pdf, "application/pdf")).error?.statusCode ===
      "403",
    "un token solo sirve para su propia ruta",
  );
  check(
    (await admin.subirConToken(sN.ruta, sN.token, pdf, "application/pdf")).error === null,
    "subida con su token: ok",
  );
  check(
    (await admin.subirConToken(sN.ruta, sN.token, PDF(5), "application/pdf")).error?.statusCode ===
      "409",
    "segunda subida con el mismo token no sobrescribe (sin upsert)",
  );
  await admin.subirConToken(sS.ruta, sS.token, PNG, "image/png");
  check(
    Object.keys(await confirmarDocumentosPostulacionImpl("b", r2.ticket)).length === 0,
    "confirmar con el slug de otro colegio: no reserva nada",
  );
  check(
    Object.keys(await confirmarDocumentosPostulacionImpl("a", "A".repeat(43))).length === 0,
    "confirmar con otro ticket: nada",
  );
  admin.llamadas = [];
  const c2 = await confirmarDocumentosPostulacionImpl("a", r2.ticket);
  check(
    c2.nacimiento === "registrado" && c2.salud === "registrado",
    "confirmación: ambos registrados",
    c2,
  );
  const registrar = admin.llamadas.filter((l) => l.tipo === "rpc:registrar_documento_postulacion");
  check(
    registrar.length === 2 && registrar.every((l) => l.detalle.p_origen === "postulacion_publica"),
    "registro con p_origen 'postulacion_publica'",
  );
  const docsDb = await sql(
    `select d.tipo_documento, d.archivo_path, d.archivo_url, d.sha256, d.sensible, d.origen, d.integridad, d.colegio_id
                              from public.matricula_documentos d join public.matriculas m on m.id = d.matricula_id
                             where m.codigo_seguimiento = $1 order by 1`,
    [r2.codigo_seguimiento],
  );
  const nac = docsDb.find((d: any) => d.tipo_documento === "Certificado de Nacimiento");
  const sal = docsDb.find((d: any) => d.tipo_documento !== "Certificado de Nacimiento");
  check(
    docsDb.length === 2 &&
      docsDb.every(
        (d: any) =>
          d.archivo_url === null &&
          d.archivo_path.startsWith(CA + "/postulaciones/") &&
          d.origen === "postulacion_publica" &&
          d.integridad === "ok" &&
          d.colegio_id === CA,
      ),
    "documentos registrados con ruta final privada, sin URL pública, integridad ok",
    docsDb,
  );
  check(
    nac.sha256 === createHash("sha256").update(pdf).digest("hex"),
    "SHA-256 del archivo completo",
  );
  check(sal.sensible === true && nac.sensible === false, "salud queda sensible; nacimiento no");
  check(
    (
      await sql("select count(*)::int n from storage.objects where name = any($1)", [
        [sN.ruta, sS.ruta],
      ])
    )[0].n === 0,
    "los objetos ya no están en la ruta de entrada (se movieron)",
  );
  check(
    Object.keys(await confirmarDocumentosPostulacionImpl("a", r2.ticket)).length === 0 &&
      (
        await sql(
          "select count(*)::int n from public.matricula_documentos d join public.matriculas m on m.id = d.matricula_id where m.codigo_seguimiento = $1",
          [r2.codigo_seguimiento],
        )
      )[0].n === 2,
    "confirmar dos veces no duplica documentos",
  );

  console.log("== Contenido inválido y tamaño distinto");
  const r3: any = await enviarPostulacionImpl(
    cabeceras("10.0.0.5"),
    entrada([
      { tipo: "notas", mime: "application/pdf", tamano: 20, nombre: "falso.pdf" },
      { tipo: "nacimiento", mime: "application/pdf", tamano: 999, nombre: "corto.pdf" },
    ]),
  );
  const html = enc("<html>12345678901234");
  await admin.subirConToken(
    r3.subidas.find((s: any) => s.tipo === "notas").ruta,
    r3.subidas.find((s: any) => s.tipo === "notas").token,
    html,
    "application/pdf",
  );
  const corto = PDF();
  await admin.subirConToken(
    r3.subidas.find((s: any) => s.tipo === "nacimiento").ruta,
    r3.subidas.find((s: any) => s.tipo === "nacimiento").token,
    corto,
    "application/pdf",
  );
  const c3 = await confirmarDocumentosPostulacionImpl("a", r3.ticket);
  check(
    c3.notas === "rechazado" && c3.nacimiento === "rechazado",
    "HTML disfrazado de PDF y tamaño distinto al declarado: rechazados",
    c3,
  );
  const anuladas = await sql(
    "select estado, motivo from public.matricula_subidas_autorizadas where ticket_hash = $1",
    [createHash("sha256").update(r3.ticket).digest("hex")],
  );
  check(
    anuladas.every((a: any) => a.estado === "anulada"),
    "autorizaciones anuladas",
    anuladas,
  );
  check(
    (
      await sql(
        "select count(*)::int n from public.matricula_storage_borrados where autorizacion_id in (select id from public.matricula_subidas_autorizadas where ticket_hash = $1)",
        [createHash("sha256").update(r3.ticket).digest("hex")],
      )
    )[0].n === 4,
    "los archivos inválidos (ruta de entrada y final de cada autorización) quedan en la cola de borrado",
  );

  console.log("== Seguimiento público");
  const ip = cabeceras("10.9.9.9");
  const s1: any = await consultarSeguimientoImpl(
    ip,
    "a",
    r1.resultado === "ok" ? (r1 as any).codigo_seguimiento.toLowerCase() : "",
    "12345678-5",
  );
  check(s1.resultado === "ok", "código (en minúsculas) + RUN correcto: ok", s1);
  check(
    JSON.stringify(Object.keys(s1.datos).sort()) ===
      JSON.stringify([
        "actualizado_en",
        "codigo_seguimiento",
        "curso_asignado",
        "curso_postula",
        "estado",
        "estudiante_nombre",
        "fecha_postulacion",
        "motivo_observacion",
        "numero_matricula",
      ]),
    "solo campos mínimos",
    Object.keys(s1.datos),
  );
  const texto = JSON.stringify(s1);
  check(
    !/12\.?345\.?678|9\.?876\.?543|TEA|Pérez Soto|juan@|observaciones/i.test(texto) &&
      s1.datos.estudiante_nombre === "Ana María P.",
    "sin RUT, PIE, apellidos completos, apoderado ni notas internas",
    texto,
  );
  check(
    (await consultarSeguimientoImpl(ip, "b", (r1 as any).codigo_seguimiento, "12345678-5"))
      .resultado === "no_encontrado",
    "otro colegio: no_encontrado (aislamiento)",
  );
  check(
    (await consultarSeguimientoImpl(ip, "a", (r1 as any).codigo_seguimiento, "11111111-1"))
      .resultado === "no_encontrado",
    "RUN incorrecto: no_encontrado (misma respuesta, sin oráculo)",
  );
  await sql(
    "update public.matriculas set estado = 'observada', motivo_observacion_publico = 'Falta certificado', observaciones_internas = 'nota secreta' where codigo_seguimiento = $1",
    [(r1 as any).codigo_seguimiento],
  );
  const s2: any = await consultarSeguimientoImpl(
    ip,
    "a",
    (r1 as any).codigo_seguimiento,
    "12345678-5",
  );
  check(
    s2.datos.motivo_observacion === "Falta certificado" &&
      !JSON.stringify(s2).includes("nota secreta"),
    "observada: muestra el motivo público y nunca las notas internas",
    s2,
  );
  const ipAtacante = cabeceras("10.66.66.66");
  let ultimo: any = null;
  for (let i = 0; i < 11; i++)
    ultimo = await consultarSeguimientoImpl(
      ipAtacante,
      "a",
      "MAT-NOEXISTE" + i,
      "1234567" + (i % 10) + "-0",
    );
  check(
    ultimo.resultado === "limitado",
    "11 intentos fallidos desde la misma IP: limitado",
    ultimo,
  );
  let porRut: any = null;
  for (let i = 0; i < 6; i++)
    porRut = await consultarSeguimientoImpl(
      cabeceras("10.77.0." + i),
      "a",
      "MAT-NOEXISTE" + i,
      "12345678-5",
    );
  check(
    porRut.resultado === "limitado",
    "6 intentos fallidos con el mismo RUN desde IPs distintas: limitado por RUN",
    porRut,
  );
  const ok2: any = await consultarSeguimientoImpl(
    cabeceras("10.8.8.8"),
    "a",
    (r1 as any).codigo_seguimiento,
    "9.876.543-3",
  );
  check(
    ok2.resultado === "no_encontrado",
    "el RUN del apoderado no sirve para consultar (solo el del estudiante)",
  );

  console.log("== Límite de envíos (5 por hora por cliente)");
  const ipEnv = cabeceras("10.55.55.55");
  const resultados: string[] = [];
  for (let i = 0; i < 6; i++)
    resultados.push((await enviarPostulacionImpl(ipEnv, entrada())).resultado);
  check(
    resultados.slice(0, 5).every((x) => x === "ok") && resultados[5] === "limitado",
    "el sexto envío queda limitado",
    resultados,
  );
  const inval = await enviarPostulacionImpl(
    cabeceras("10.56.0.1"),
    entrada([], { curso_postula_id: "bbbbbbbb-2222-0000-0000-000000000002" }),
  );
  check(inval.resultado === "curso_invalido", "curso de otro colegio: curso_invalido (SQL)", inval);

  console.log("== Mantenimiento (B1)");
  await sql(
    "update public.portal_matricula_control set modo = 'mantenimiento', mensaje = 'Cerrado por mantención' where id = 1",
  );
  const mt: any = await enviarPostulacionImpl(cabeceras("10.0.1.1"), entrada());
  check(
    mt.resultado === "mantenimiento" && mt.mensaje === "Cerrado por mantención",
    "en mantenimiento no se crea nada y se informa el mensaje",
    mt,
  );
  await sql(
    "update public.portal_matricula_control set modo = 'activo', mensaje = null where id = 1",
  );

  console.log("== Secretaría (D16)");
  const [mat] = await sql("select id from public.matriculas where codigo_seguimiento = $1", [
    (r1 as any).codigo_seguimiento,
  ]);
  let es: unknown = null;
  try {
    await incorporarDocumentoSecretariaImpl("tB", {
      matriculaId: mat.id,
      tipo: "otro",
      mime: "application/pdf",
      tamano: 10,
      nombre: "x.pdf",
      sensible: false,
    });
  } catch (e) {
    es = e;
  }
  check(
    (es as Error)?.name === "SecretariaNoAutorizada",
    "admin de otro colegio: no autorizado",
    es,
  );
  const pdfS = PDF(1);
  const emi = await incorporarDocumentoSecretariaImpl("tA", {
    matriculaId: mat.id,
    tipo: "otro",
    mime: "application/pdf",
    tamano: pdfS.length,
    nombre: "anexo.pdf",
    sensible: false,
  });
  check(
    emi.ruta.startsWith(CA + "/entrantes/") && emi.ticket.length === 43,
    "admin del colegio: autorización y token",
  );
  await admin.subirConToken(emi.ruta, emi.token, pdfS, "application/pdf");
  check(
    Object.keys(await confirmarDocumentoSecretariaImpl("tB", emi.ticket)).length === 0,
    "confirmar con otro usuario: nada",
  );
  const cs = await confirmarDocumentoSecretariaImpl("tA", emi.ticket);
  check(cs.otro === "registrado", "confirmación de secretaría: registrado", cs);
  process.env.SEGUIMIENTO_SALT = "";
  es = null;
  try {
    await incorporarDocumentoSecretariaImpl("tA", {
      matriculaId: mat.id,
      tipo: "otro",
      mime: "application/pdf",
      tamano: 10,
      nombre: "x.pdf",
      sensible: false,
    });
  } catch (e) {
    es = e;
  }
  check(es instanceof ServicioNoDisponible, "secretaría sin salt: 503", es);
  process.env.SEGUIMIENTO_SALT = SALT;

  console.log("== Cron: autenticación");
  const reqCron = (auth?: string) =>
    new Request("https://x/api/cron/matriculas", { headers: auth ? { authorization: auth } : {} });
  const env = (o: Record<string, string>) => ({ ...process.env, ...o }) as NodeJS.ProcessEnv;
  const obtener = () => admin as any;
  check(
    (
      await ejecutarCronMatriculas(
        reqCron("Bearer x"),
        env({ CRON_SECRET: "", VERCEL_ENV: "production" }),
        obtener,
      )
    ).status === 503,
    "sin CRON_SECRET: 503",
  );
  check(
    (
      await ejecutarCronMatriculas(
        reqCron(),
        env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
        obtener,
      )
    ).status === 401,
    "sin Authorization: 401",
  );
  check(
    (
      await ejecutarCronMatriculas(
        reqCron("Bearer " + CRON + "x"),
        env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
        obtener,
      )
    ).status === 401,
    "secreto incorrecto: 401",
  );
  check(
    (
      await ejecutarCronMatriculas(
        reqCron("bearer " + CRON),
        env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
        obtener,
      )
    ).status === 401,
    "esquema en minúsculas: 401",
  );
  check(
    (
      await ejecutarCronMatriculas(
        reqCron("Bearer " + CRON),
        env({ CRON_SECRET: CRON, VERCEL_ENV: "preview" }),
        obtener,
      )
    ).status === 404,
    "fuera de producción: 404",
  );
  check(
    (
      await ejecutarCronMatriculas(
        reqCron("Bearer " + CRON),
        env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
        () => {
          throw new ConfiguracionServidorError("falta_service_role");
        },
      )
    ).status === 503,
    "configuración inválida: 503",
  );
  await sql(
    "insert into public.cron_ejecuciones (nombre, ejecucion, lease_hasta) values ('matriculas', gen_random_uuid(), now() + interval '5 minutes') on conflict (nombre) do update set lease_hasta = excluded.lease_hasta",
  );
  const omit = await ejecutarCronMatriculas(
    reqCron("Bearer " + CRON),
    env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
    obtener,
  );
  check(
    (await omit.json()).omitido === "otra_ejecucion_en_curso",
    "exclusión mutua: con un arrendamiento vigente no se ejecuta",
  );
  await sql("update public.cron_ejecuciones set lease_hasta = null where nombre = 'matriculas'");

  console.log("== Cron: rescate, limpieza, borrados, auditoría y contenido");
  // a) Subida sin confirmar (página cerrada): se rescata
  const pdfR = PDF(2);
  const r4: any = await enviarPostulacionImpl(
    cabeceras("10.0.2.1"),
    entrada([{ tipo: "notas", mime: "application/pdf", tamano: pdfR.length, nombre: "notas.pdf" }]),
  );
  await admin.subirConToken(r4.subidas[0].ruta, r4.subidas[0].token, pdfR, "application/pdf");
  const th4 = createHash("sha256").update(r4.ticket).digest("hex");
  await sql(
    "update public.matricula_subidas_autorizadas set emitida_en = emitida_en - interval '20 minutes', expira_en = expira_en - interval '20 minutes' where ticket_hash = $1",
    [th4],
  );
  // b) Las autorizaciones anuladas del caso inválido, ya vencidas: se programan y se borran
  const th3 = createHash("sha256").update(r3.ticket).digest("hex");
  await sql(
    "update public.matricula_subidas_autorizadas set emitida_en = emitida_en - interval '3 hours', expira_en = expira_en - interval '3 hours' where ticket_hash = $1",
    [th3],
  );
  // c) Un documento registrado cuyo objeto cambió de versión: la auditoría lo marca
  await sql("update storage.objects set version = 'otra' where name = $1", [nac.archivo_path]);
  // d) Un objeto ajeno al circuito
  await admin.crearObjeto(CA + "/entrantes/ajeno.pdf", PDF(3), "application/pdf");
  await sql("delete from public.cron_ejecuciones where nombre = 'matriculas_diario'");

  const logs: string[] = [];
  const log0 = console.log,
    err0 = console.error;
  console.log = (...a: unknown[]) => {
    logs.push(a.map(String).join(" "));
  };
  console.error = (...a: unknown[]) => {
    logs.push(a.map(String).join(" "));
  };
  const res = await ejecutarCronMatriculas(
    reqCron("Bearer " + CRON),
    env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
    obtener,
  );
  console.log = log0;
  console.error = err0;
  const cuerpo: any = await res.json();
  check(
    res.status === 200 && cuerpo.reconciliadas >= 1 && cuerpo.registradas >= 1,
    "rescate: la subida sin confirmar se registra",
    cuerpo,
  );
  check(
    (
      await sql(
        "select count(*)::int n from public.matricula_documentos d join public.matriculas m on m.id = d.matricula_id where m.codigo_seguimiento = $1",
        [r4.codigo_seguimiento],
      )
    )[0].n === 1,
    "el documento rescatado existe",
  );
  check(
    cuerpo.programadas >= 2 && cuerpo.borrados_intentados >= 2,
    "autorizaciones vencidas: limpieza programada y borrados ejecutados",
    cuerpo,
  );
  check(
    (
      await sql(
        "select count(*)::int n from public.matricula_storage_borrados where estado = 'borrado'",
      )
    )[0].n >= 2,
    "borrados confirmados contra storage.objects",
  );
  check(
    (
      await sql("select integridad from public.matricula_documentos where archivo_path = $1", [
        nac.archivo_path,
      ])
    )[0].integridad === "alterado" && cuerpo.alteradas >= 1,
    "auditoría de identidad: documento con objeto cambiado → alterado",
  );
  check(
    cuerpo.diario === true && cuerpo.contenido_verificado >= 1,
    "tarea diaria: verificación de contenido de una muestra",
    cuerpo,
  );
  // Ajenos: el objeto creado aquí y el legado del colegio B que ningún documento referencia
  // (su URL apuntaba a otra matrícula y M1b no la convirtió).
  check(
    cuerpo.objetos_ajenos === 2 && cuerpo.objetos_ajenos_truncado === false,
    "recuento de objetos ajenos (sin borrarlos), incluidos legados con '/' en el nombre",
    cuerpo.objetos_ajenos,
  );
  check(
    (
      await sql("select count(*)::int n from storage.objects where name = $1", [
        CA + "/entrantes/ajeno.pdf",
      ])
    )[0].n === 1,
    "el objeto ajeno no se borra",
  );
  const [ce] = await sql(
    "select lease_hasta, terminada_en, resultado from public.cron_ejecuciones where nombre = 'matriculas'",
  );
  check(
    ce.lease_hasta === null && ce.terminada_en !== null && ce.resultado?.registradas >= 1,
    "resultado registrado en cron_ejecuciones y arrendamiento liberado",
    ce,
  );
  const todo = logs.join("\n") + JSON.stringify(cuerpo) + JSON.stringify(ce.resultado);
  check(
    !todo.includes(CA) && !/postulaciones\/|entrantes\/|12\.?345|Ana María|Pérez/.test(todo),
    "registros y resultados sin rutas ni datos personales",
    logs,
  );
  const res2: any = await (
    await ejecutarCronMatriculas(
      reqCron("Bearer " + CRON),
      env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
      obtener,
    )
  ).json();
  check(res2.diario === false, "la tarea diaria no se repite en la misma jornada");
  // Contenido cambiado con la misma identidad: la verificación de contenido lo detecta
  await sql("delete from public.cron_ejecuciones where nombre = 'matriculas_diario'");
  const [obj] = await sql("select id from storage.objects where name = $1", [sal.archivo_path]);
  admin.bytes.set(obj.id, {
    datos: new Uint8Array([...PNG.slice(0, 8), 9, 9, 9, 9]),
    mime: "image/png",
  });
  await sql(
    "update public.matricula_documentos set contenido_verificado_en = null where archivo_path = $1",
    [sal.archivo_path],
  );
  const res3: any = await (
    await ejecutarCronMatriculas(
      reqCron("Bearer " + CRON),
      env({ CRON_SECRET: CRON, VERCEL_ENV: "production" }),
      obtener,
    )
  ).json();
  check(
    res3.contenido_alterado >= 1 &&
      (
        await sql("select integridad from public.matricula_documentos where archivo_path = $1", [
          sal.archivo_path,
        ])
      )[0].integridad === "alterado",
    "contenido distinto con la misma identidad: alterado",
    res3,
  );

  await pg.end();
  await su.end();
  console.log(`\nRESULTADO: ${fallos ? fallos + " FALLOS" : "OK"} (${total - fallos}/${total})`);
  process.exit(fallos ? 1 : 0);
})().catch((e) => {
  console.error("ERROR", e);
  process.exit(2);
});
