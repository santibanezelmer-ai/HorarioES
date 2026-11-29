/* eslint-disable @typescript-eslint/no-explicit-any -- doble de prueba del cliente Supabase */
// Uso: node supabase/tests/comportamiento/construir.mjs "$PWD" supabase/tests/comportamiento/prueba-comportamiento.test.ts /tmp/x.cjs && node /tmp/x.cjs
// Pruebas de COMPORTAMIENTO de la descarga firmada (R1) y de la subida de secretaría.
// El código bajo prueba es el real (src/lib/*.server.ts); solo se sustituye el cliente Supabase.
import { estado } from "./admin-falso";
import {
  obtenerUrlDocumentoImpl,
  NoAutorizado,
  DocumentoNoDisponible,
} from "@/lib/documentos-matricula.server";
import { estadoPortalMatriculaImpl } from "@/lib/portal-matricula.server";
import {
  incorporarDocumentoSecretariaImpl,
  confirmarDocumentoSecretariaImpl,
  SecretariaNoAutorizada,
} from "@/lib/secretaria-documentos.server";

const CA = "aaaaaaaa-0000-0000-0000-000000000001",
  CB = "bbbbbbbb-0000-0000-0000-000000000002";
const MA = "aaaaaaaa-3333-0000-0000-000000000001",
  MB = "bbbbbbbb-3333-0000-0000-000000000001";
let fallos = 0;
const check = (c: boolean, m: string, x?: unknown) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}${c ? "" : "  " + JSON.stringify(x)}`);
  if (!c) fallos++;
};
const firmas = () => estado.llamadas.filter((l) => l.tipo === "firmar");
const accesos = () => (estado.tablas.documento_accesos ?? []).map((a) => a.resultado);

function reiniciar() {
  estado.llamadas = [];
  estado.fallarInsercionAccesos = false;
  estado.usuarios = { tA: "adminA", tB: "adminB", tI: "inspA", tD: "docA", tS: "super" };
  estado.tablas = {
    matriculas: [
      { id: MA, colegio_id: CA },
      { id: MB, colegio_id: CB },
    ],
    user_roles: [
      { user_id: "adminA", colegio_id: CA, role: "admin" },
      { user_id: "adminB", colegio_id: CB, role: "admin" },
      { user_id: "inspA", colegio_id: CA, role: "inspectoria" },
      { user_id: "docA", colegio_id: CA, role: "docente" },
      { user_id: "super", colegio_id: null, role: "superadmin" },
    ],
    matricula_documentos: [
      {
        id: "d1",
        matricula_id: MA,
        colegio_id: CA,
        sensible: false,
        archivo_path: `${CA}/${MA}/a.pdf`,
        nombre_archivo: "a.pdf",
        origen: "legado",
        integridad: null,
      },
      {
        id: "d2",
        matricula_id: MA,
        colegio_id: CA,
        sensible: true,
        archivo_path: `${CA}/${MA}/s.pdf`,
        nombre_archivo: "s.pdf",
        origen: "legado",
      },
      {
        id: "d3",
        matricula_id: MB,
        colegio_id: CA,
        sensible: false,
        archivo_path: `${CA}/x.pdf`,
        nombre_archivo: "x",
      }, // matrícula de otro colegio
      {
        id: "d4",
        matricula_id: MA,
        colegio_id: CA,
        sensible: false,
        archivo_path: `${CB}/${MB}/b.pdf`,
        nombre_archivo: "b",
      }, // ruta de otro colegio
      {
        id: "d5",
        matricula_id: MA,
        colegio_id: CA,
        sensible: false,
        archivo_path: null,
        nombre_archivo: "u",
        archivo_url: "https://drive.example.com/u",
      },
      {
        id: "d6",
        matricula_id: MA,
        colegio_id: CA,
        sensible: false,
        archivo_path: `${CA}/p/6.pdf`,
        nombre_archivo: "6",
        integridad: "alterado",
        origen: "secretaria",
      },
      {
        id: "d7",
        matricula_id: MA,
        colegio_id: CA,
        sensible: false,
        archivo_path: `${CA}/p/7.pdf`,
        nombre_archivo: "7",
        origen: "secretaria",
        objeto_id: "o7",
        objeto_version: "v1",
        etag: "e7",
        tamano_bytes: 10,
        integridad: "ok",
      },
    ],
    documento_accesos: [],
  };
  estado.rpc = {
    identidad_objeto_matricula: ({ p_ruta }: any) =>
      p_ruta.endsWith("7.pdf")
        ? [{ objeto_id: "o7", objeto_version: "v2", etag: "e7", tamano: 10 }]
        : [],
  };
}
async function intentar(token: string, doc: string) {
  try {
    return { ok: await obtenerUrlDocumentoImpl(token, doc) };
  } catch (e) {
    return { err: e };
  }
}

(async () => {
  console.log("== Descarga firmada");
  reiniciar();
  let r: any = await intentar("tA", "d1");
  check(
    !!r.ok &&
      firmas().length === 1 &&
      firmas()[0].detalle.ruta === `${CA}/${MA}/a.pdf` &&
      firmas()[0].detalle.ttl === 60 &&
      accesos()[0] === "url_emitida",
    "admin del colegio: URL de 60 s para la ruta del documento, acceso registrado antes",
    r,
  );
  reiniciar();
  r = await intentar("tB", "d1");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0 && accesos()[0] === "denegado",
    "admin de OTRO colegio: denegado, sin URL, intento registrado",
    r,
  );
  reiniciar();
  r = await intentar("tS", "d1");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0,
    "superadmin sin rol en el colegio: denegado (D11)",
    r,
  );
  reiniciar();
  r = await intentar("tD", "d1");
  check(r.err instanceof NoAutorizado && firmas().length === 0, "docente: denegado", r);
  reiniciar();
  r = await intentar("tI", "d2");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0,
    "inspectoría y documento sensible: denegado",
    r,
  );
  reiniciar();
  r = await intentar("tI", "d1");
  check(!!r.ok && firmas().length === 1, "inspectoría y documento no sensible: permitido", r);
  reiniciar();
  r = await intentar("tA", "d3");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0,
    "documento cuyo colegio no coincide con el de su matrícula: denegado",
    r,
  );
  reiniciar();
  r = await intentar("tA", "d4");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0 && accesos()[0] === "denegado",
    "ruta de Storage de OTRO colegio: denegado aunque el rol sea válido",
    r,
  );
  reiniciar();
  r = await intentar("tA", "d5");
  check(
    r.err instanceof DocumentoNoDisponible && firmas().length === 0,
    "documento sin archivo_path (URL no convertida): no disponible, sin URL",
    r,
  );
  reiniciar();
  r = await intentar("tA", "d6");
  check(
    r.err instanceof DocumentoNoDisponible &&
      firmas().length === 0 &&
      accesos()[0] === "integridad_fallida",
    "integridad 'alterado': sin URL, registrado",
    r,
  );
  reiniciar();
  r = await intentar("tA", "d7");
  const d7 = estado.tablas.matricula_documentos.find((d) => d.id === "d7")!;
  check(
    r.err instanceof DocumentoNoDisponible && firmas().length === 0 && d7.integridad === "alterado",
    "objeto cambiado (otra versión): sin URL y marcado 'alterado'",
    r,
  );
  reiniciar();
  estado.fallarInsercionAccesos = true;
  r = await intentar("tA", "d1");
  check(!!r.err && firmas().length === 0, "si no se puede registrar el acceso, no se emite URL", r);
  reiniciar();
  r = await intentar("token-falso", "d1");
  check(r.err instanceof NoAutorizado && firmas().length === 0, "token inválido: denegado", r);
  reiniciar();
  r = await intentar("tA", "no-existe");
  check(
    r.err instanceof NoAutorizado && firmas().length === 0,
    "documento inexistente: denegado (misma respuesta que sin permiso)",
    r,
  );

  console.log("== Subida de secretaría");
  process.env.SEGUIMIENTO_SALT = "s".repeat(40);
  reiniciar();
  estado.rpc.emitir_subida_secretaria = (a: any) => ({
    resultado: "ok",
    autorizacion_id: "z",
    ruta: `${CA}/entrantes/z.pdf`,
    _a: a,
  });
  const sol = {
    matriculaId: MA,
    tipo: "otro" as const,
    mime: "application/pdf",
    tamano: 10,
    nombre: "x.pdf",
    sensible: false,
  };
  const em: any = await incorporarDocumentoSecretariaImpl("tA", sol);
  const emA = estado.llamadas.find((l) => l.tipo === "rpc:emitir_subida_secretaria")!.detalle;
  const fs = estado.llamadas.find((l) => l.tipo === "firmar_subida")!.detalle;
  check(
    emA.p_user_id === "adminA" &&
      /^sec:[0-9a-f]{64}$/.test(emA.p_clave_sec) &&
      /^[0-9a-f]{64}$/.test(emA.p_ticket_hash),
    "emitir usa el usuario del token validado (no del cliente), clave HMAC y hash del ticket",
    emA,
  );
  check(
    em.ticket.length === 43 && fs.ruta === `${CA}/entrantes/z.pdf` && fs.o === undefined,
    "token de subida para la ruta generada por la base, sin upsert",
    fs,
  );
  reiniciar();
  let err: any = null;
  try {
    await incorporarDocumentoSecretariaImpl("token-falso", sol);
  } catch (e) {
    err = e;
  }
  check(
    err instanceof SecretariaNoAutorizada &&
      !estado.llamadas.some((l) => l.tipo.startsWith("rpc:")),
    "token inválido: rechazado antes de llamar a la base",
    err,
  );
  reiniciar();
  estado.rpc.emitir_subida_secretaria = () => ({ resultado: "no_autorizado" });
  err = null;
  try {
    await incorporarDocumentoSecretariaImpl("tB", sol);
  } catch (e) {
    err = e;
  }
  check(
    err instanceof SecretariaNoAutorizada &&
      !estado.llamadas.some((l) => l.tipo === "firmar_subida"),
    "base responde no_autorizado: sin token de subida",
    err,
  );
  reiniciar();
  estado.rpc.reservar_subidas_secretaria = () => [];
  const conf = await confirmarDocumentoSecretariaImpl("tB", "A".repeat(43));
  const res = estado.llamadas.find((l) => l.tipo === "rpc:reservar_subidas_secretaria")!.detalle;
  check(
    res.p_user_id === "adminB" &&
      Object.keys(conf).length === 0 &&
      !estado.llamadas.some((l) => l.tipo === "rpc:registrar_documento_postulacion"),
    "confirmar revalida en la base con el usuario del token; sin reserva no se mueve ni registra nada",
    { res, conf },
  );
  reiniciar();
  delete process.env.SEGUIMIENTO_SALT;
  err = null;
  try {
    await incorporarDocumentoSecretariaImpl("tA", sol);
  } catch (e) {
    err = e;
  }
  check(
    !!err && !estado.llamadas.some((l) => l.tipo.startsWith("rpc:")),
    "sin SEGUIMIENTO_SALT: falla cerrado, sin llamar a la base",
    String(err),
  );

  console.log("== Estado del portal: recepción de documentos en línea");
  reiniciar();
  estado.tablas.portal_matricula_control = [{ id: 1, modo: "activo", mensaje: null }];
  estado.rpc.bucket_matriculas_privado = () => false;
  let ep: any = await estadoPortalMatriculaImpl();
  check(
    ep.modo === "activo" && ep.documentosEnLinea === true,
    "antes de M1b (bucket público): el formulario sigue ofreciendo adjuntar",
    ep,
  );
  estado.rpc.bucket_matriculas_privado = () => true;
  ep = await estadoPortalMatriculaImpl();
  check(
    ep.modo === "activo" && ep.documentosEnLinea === false,
    "después de M1b (bucket privado): formulario activo, sin subida en línea",
    ep,
  );
  delete estado.rpc.bucket_matriculas_privado;
  ep = await estadoPortalMatriculaImpl();
  check(
    ep.modo === "activo" && ep.documentosEnLinea === null,
    "si no se puede consultar el bucket: indeterminado (el formulario avisa de cada fallo de subida)",
    ep,
  );
  estado.tablas.portal_matricula_control = [{ id: 1, modo: "mantenimiento", mensaje: "Cerrado" }];
  estado.rpc.bucket_matriculas_privado = () => true;
  ep = await estadoPortalMatriculaImpl();
  check(
    ep.modo === "mantenimiento" && ep.mensaje === "Cerrado",
    "B1 (mantenimiento) sigue funcionando igual",
    ep,
  );

  console.log(fallos ? `RESULTADO: ${fallos} FALLOS` : "RESULTADO: OK");
  process.exit(fallos ? 1 : 0);
})();
