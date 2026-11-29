# Pruebas SEMÁNTICAS de aprobar_matricula y M1b sobre PostgreSQL 16 LOCAL (no producción).
# Base: réplica mínima de Supabase (00_base_supabase_stub.sql) + datos (01_datos_previos.sql) + M1a real.
# Uso (como root, Linux con PostgreSQL 16):
#   bash supabase/tests/semantica/reconstruir.sh "$PWD" && python3 supabase/tests/semantica/test_semantico_m1b.py "$PWD"
# Cada caso corre en su propia transacción y se deshace; se impersonan anon/authenticated/service_role
# igual que PostgREST (SET ROLE + request.jwt.claim.*).
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from pg import psql, archivo, clonar
REPO = sys.argv[1]
MIG = REPO + "/supabase/migrations/"; RB = REPO + "/supabase/rollback/"
APR = MIG + "20261201120050_aprobar_matricula_autorizada.sql"
M1B = MIG + "20261201120100_fase1b_privacidad_matriculas.sql"
CA, CB = "aaaaaaaa-0000-0000-0000-000000000001", "bbbbbbbb-0000-0000-0000-000000000002"
MA1, MA2, MA3, MB1 = ("aaaaaaaa-3333-0000-0000-000000000001", "aaaaaaaa-3333-0000-0000-000000000002",
                      "aaaaaaaa-3333-0000-0000-000000000003", "bbbbbbbb-3333-0000-0000-000000000001")
KA, KB = "aaaaaaaa-2222-0000-0000-000000000001", "bbbbbbbb-2222-0000-0000-000000000002"
ADM_A, DOC_A, ADM_B, SUPER, INSP_A, UTP_A = ["00000000-0000-0000-0000-00000000000" + c for c in "abcdef"]
fallos = []
def check(cond, msg, extra=""):
    print(("PASS " if cond else "FAIL ") + msg + (f"  [{extra}]" if (extra and not cond) else ""))
    if not cond: fallos.append(msg)
def aprobar(db, mat, curso, revisor="null", **kw):
    rv = f"'{revisor}'" if revisor != "null" else "null"
    return psql(db, f"select public.aprobar_matricula('{mat}', '{curso}', {rv});", **kw)

clonar("m1b", "post_m1a")
db = "t_apr"; clonar("post_m1a", db)

print("== Situación previa (función original simulada, vulnerable)")
o, e, _ = aprobar(db, MB1, KA, rol="anon")
check(e is None and "numero_matricula" in o, "ANTES: anon podía aprobar y con curso de otro colegio (vulnerabilidad reproducida)", o or e)

print("== Migración 20261201120050")
rc, err = archivo(db, APR); check(rc == 0, "se aplica sin errores", err)
rc, err = archivo(db, APR); check(rc == 0, "es idempotente (segunda ejecución sin errores)", err)
o, e, _ = psql(db, "select count(*) from pg_proc where proname='aprobar_matricula_nucleo';")
check(o == "1", "existe un único núcleo tras dos ejecuciones")
o, e, _ = psql(db, "select prosrc like '%numero_matricula%' from pg_proc where proname='aprobar_matricula_nucleo';")
check(o == "t", "el núcleo es la función original (no el envoltorio)")

o, e, _ = aprobar(db, MA1, KA, rol="anon")
check(e and e[0] == "42501", "anon: permiso denegado", e)
o, e, _ = aprobar(db, MA1, KA, rol="authenticated")
check(e and e[0] == "42501", "authenticated sin auth.uid(): denegado", e)
o, e, _ = aprobar(db, MA1, KA, rol="authenticated", sub=DOC_A)
check(e and e[0] == "42501", "docente del mismo colegio: denegado", e)
o, e, _ = aprobar(db, MA1, KA, rol="authenticated", sub=INSP_A)
check(e and e[0] == "42501", "inspectoría del mismo colegio: denegado", e)
o, e, _ = aprobar(db, MA1, KA, rol="authenticated", sub=ADM_B)
check(e and e[0] == "42501", "admin de OTRO colegio: denegado", e)
o, e, _ = aprobar(db, MA1, KA, ADM_B, rol="authenticated", sub=ADM_A)
check(e and e[0] == "42501", "p_revisor_id distinto de auth.uid(): denegado (no falsificable)", e)
o, e, _ = aprobar(db, MA1, KB, rol="authenticated", sub=ADM_A)
check(e and e[0] == "22023", "curso de otro colegio: rechazado", e)
o, e, _ = aprobar(db, MA2, KA, rol="authenticated", sub=ADM_A)
check(e and e[0] == "22023", "matrícula ya aprobada: rechazada", e)
o, e, _ = aprobar(db, "aaaaaaaa-3333-0000-0000-0000000000ff", KA, rol="authenticated", sub=ADM_A)
check(e and e[0] == "P0002", "matrícula inexistente: rechazada", e)

o, e, _ = psql(db, f"""select public.aprobar_matricula('{MA1}', '{KA}', '{ADM_A}')->>'numero_matricula' is not null;
  reset role; select revisado_por, estado from public.matriculas where id = '{MA1}';""", rol="authenticated", sub=ADM_A)
check(e is None and o.splitlines()[0] == "t" and o.splitlines()[1] == f"{ADM_A}|aprobada",
      "admin del colegio, llamada igual que el frontend (p_revisor_id = user.id): aprobada, revisor = auth.uid(), data.numero_matricula accesible", o or e)
o, e, _ = psql(db, f"select (public.aprobar_matricula('{MA3}', '{KA}') ? 'numero_matricula'); reset role; select revisado_por from public.matriculas where id='{MA3}';",
               rol="authenticated", sub=UTP_A)
check(e is None and o.splitlines() == ["t", UTP_A], "UTP sin p_revisor_id: aprobada con revisor = auth.uid()", o or e)
o, e, _ = aprobar(db, MB1, KB, rol="authenticated", sub=SUPER)
check(e is None, "superadmin (role superadmin, colegio_id nulo): puede aprobar en cualquier colegio", e)
o, e, _ = psql(db, f"""insert into public.user_roles (user_id, colegio_id, role) values ('00000000-0000-0000-0000-000000000099', '{CA}', 'superadmin');""", rollback=False)
o, e, _ = aprobar(db, MB1, KB, rol="authenticated", sub="00000000-0000-0000-0000-000000000099")
check(e and e[0] == "42501", "fila 'superadmin' ligada a un colegio NO es superadmin de plataforma (regla de tenant.server.ts)", e)

o, e, _ = aprobar(db, MA1, KA, rol="service_role", jwt_role="service_role")
check(e and e[0] == "42501", "service_role sin revisor: denegado", e)
o, e, _ = aprobar(db, MA1, KA, DOC_A, rol="service_role", jwt_role="service_role")
check(e and e[0] == "42501", "service_role con revisor docente: denegado", e)
o, e, _ = aprobar(db, MA1, KA, ADM_A, rol="service_role", jwt_role="service_role")
check(e is None, "service_role con revisor admin del colegio: aprobada", e)
for r in ("anon", "authenticated", "service_role"):
    o, e, _ = psql(db, f"select public.aprobar_matricula_nucleo('{MA1}', '{KA}', '{ADM_A}');", rol=r, sub=ADM_A)
    check(e and e[0] == "42501", f"{r}: no puede llamar al núcleo directamente", e)

print("== Rollback de aprobar_matricula")
db2 = "t_apr_down"; clonar("t_apr", db2)
rc, err = archivo(db2, RB + "aprobar_matricula_down.sql"); check(rc == 0, "aprobar_matricula_down se aplica", err)
o, e, _ = psql(db2, """select has_function_privilege('anon','public.aprobar_matricula(uuid,uuid,uuid)','execute'),
  has_function_privilege('authenticated','public.aprobar_matricula(uuid,uuid,uuid)','execute'),
  to_regprocedure('public.aprobar_matricula_nucleo(uuid,uuid,uuid)') is null;""")
check(o == "f|t|t", "tras el rollback: original restaurada, anon sigue sin EXECUTE", o)
rc, err = archivo(db2, APR); check(rc == 0, "se puede volver a aplicar después del rollback", err)

print("== M1b")
clonar("t_apr", "pre_m1b")
db = "t_m1b"; clonar("pre_m1b", db)
o, e, _ = psql(db, "insert into storage.objects (bucket_id, name) values ('matriculas', 'x/anon.pdf') returning 1;", rol="anon")
check(e is None, "ANTES de M1b: anon podía subir al bucket (vulnerabilidad reproducida)", e)
rc, err = archivo(db, M1B); check(rc == 0, "M1b se aplica sin errores", err)
rc, err = archivo(db, M1B); check(rc == 0, "M1b es idempotente (segunda ejecución sin errores)", err)
o, e, _ = psql(db, "select public, file_size_limit, array_to_string(allowed_mime_types, ',') from storage.buckets where id='matriculas';")
check(o == "f|10485760|application/pdf,image/jpeg,image/png,image/webp,image/heic", "bucket privado, 10 MB y 5 MIME", o)
o, e, _ = psql(db, "select string_agg(policyname, ',' order by policyname) from pg_policies where schemaname='storage';")
check(o == "Intranet lectura", "solo queda la política ajena (intranet); ninguna de matriculas", o)
o, e, _ = psql(db, "insert into storage.objects (bucket_id, name) values ('matriculas', 'x/anon.pdf');", rol="anon")
check(e and e[0] == "42501", "anon: no puede subir al bucket", e)
o, e, _ = psql(db, "select count(*) from storage.objects where bucket_id='matriculas';", rol="authenticated", sub=DOC_A)
check(o == "0", "authenticated: no ve objetos de matriculas", o)
o, e, _ = psql(db, f"insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values ('{MA1}','Otro','x','https://evil');", rol="anon")
check(e and e[0] == "42501", "anon: no puede insertar enlaces en matricula_documentos", e)
o, e, _ = psql(db, "select count(*) from storage.objects where bucket_id='matriculas';", rol="service_role", jwt_role="service_role")
check(o == "3", "service_role: sigue leyendo los objetos (los flujos autorizados funcionan)", o)

print("== Conversión de URLs legadas")
o, e, _ = psql(db, "select id, coalesce(archivo_path,'-'), coalesce(archivo_url,'-') from public.matricula_documentos order by id;")
f = {l.split("|")[0][-1]: l.split("|")[1:] for l in o.splitlines()}
check(f["1"][0] == f"{CA}/{MA1}/1700000000000_Certificado de Estudios / Notas.pdf" and f["1"][1] == "-", "L1 (codificada, con espacios y '/'): convertida a la ruta real decodificada", f.get("1"))
check(f["2"][0].endswith("1700000000001_Certificado de Nacimiento.pdf") and f["2"][1] == "-", "L2 (con ?query): convertida", f.get("2"))
check(f["3"] == ["-", "https://drive.example.com/archivo.pdf"], "L3 externa: intacta (referencia conservada)", f.get("3"))
check(f["4"][0] == "-" and "bbbbbbbb" in f["4"][1], "L4 objeto de otro colegio: NO convertida, URL conservada", f.get("4"))
check(f["5"][0] == "-" and f["5"][1].endswith("nada.pdf"), "L5 objeto inexistente: NO convertida, URL conservada", f.get("5"))
check(f["6"][0] == "-" and "%ZZ" in f["6"][1], "L6 codificación inválida: NO convertida, URL conservada", f.get("6"))
check(f["7"][0] == "-" and "otroproyecto" in f["7"][1], "L7 otro proyecto: NO convertida, URL conservada", f.get("7"))
o, e, _ = psql(db, "select count(*), bool_and(archivo_url_original like 'https://sxadthmnijgitmxpdjbu%') from public.matricula_documentos_url_legada;")
check(o == "2|t", "registro con las 2 URLs originales convertidas", o)
o, e, _ = psql(db, f"""insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values
 ('{MA1}','Otro','n','https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/{CA}/{MA1}/1700000000001_Certificado%20de%20Nacimiento.pdf') returning archivo_path is null, archivo_url is null;""",
 rol="service_role", jwt_role="service_role")
check(o == "t|f", "inserción nueva con ruta YA usada por otro documento: no se convierte (no se duplican rutas)", o)
o, e, _ = psql(db, f"""insert into storage.objects (bucket_id, name) values ('matriculas', '{CA}/{MA1}/nuevo legado.pdf');
 insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values
 ('{MA1}','Otro','n','https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/{CA}/{MA1}/nuevo%20legado.pdf') returning archivo_path, archivo_url is null;""")
check(o == f"{CA}/{MA1}/nuevo legado.pdf|t", "inserción nueva convertible: el trigger la convierte", o)

for fn in ("public.decodificar_porcentaje_url(text)", "public.ruta_legada_valida(text, uuid, uuid, uuid)", "public.normalizar_url_legada_documento()"):
    o, e, _ = psql(db, f"select has_function_privilege('anon', '{fn}', 'execute'), has_function_privilege('authenticated', '{fn}', 'execute'), has_function_privilege('service_role', '{fn}', 'execute');")
    check(o == "f|f|f", f"{fn}: interna, sin EXECUTE para anon, authenticated ni service_role", o)
o, e, _ = psql(db, "select public.ruta_legada_valida('x', null, null, null);", rol="service_role", jwt_role="service_role")
check(e and e[0] == "42501", "service_role no puede invocar ruta_legada_valida directamente", e)
o, e, _ = psql(db, f"""reset role; insert into storage.objects (bucket_id, name) values ('matriculas', '{CA}/{MA1}/sr.pdf');
 set local role service_role;
 insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values
 ('{MA1}','Otro','n','https://sxadthmnijgitmxpdjbu.supabase.co/storage/v1/object/public/matriculas/{CA}/{MA1}/sr.pdf') returning archivo_path, archivo_url is null;""",
 jwt_role="service_role")
check(o == f"{CA}/{MA1}/sr.pdf|t", "inserción por service_role: el trigger convierte igualmente (no necesita EXECUTE del llamador)", o or e)

print("== M1b se detiene ante políticas inesperadas (sin aplicar nada)")
db3 = "t_m1b_abort"; clonar("pre_m1b", db3)
psql(db3, "create policy \"Otra de matriculas\" on storage.objects for select to authenticated using (bucket_id = 'matriculas');", rollback=False)
rc, err = archivo(db3, M1B)
o, e, _ = psql(db3, "select public from storage.buckets where id='matriculas'; select count(*) from public.matricula_documentos where archivo_path is not null;")
check(rc != 0 and o.splitlines() == ["t", "0"], "aborta y no cambia nada (transacción completa)", f"rc={rc} {o} {err}")

print("== Rollback de M1b")
db4 = "t_m1b_down"; clonar("t_m1b", db4)
rc, err = archivo(db4, RB + "fase1b_down.sql"); check(rc == 0, "fase1b_down se aplica", err)
o, e, _ = psql(db4, """select public from storage.buckets where id='matriculas';
 select count(*) from pg_policies where schemaname='storage' and policyname like '%matriculas%';
 select count(*) from public.matricula_documentos_url_legada; select count(*) from public.matricula_documentos where archivo_path is not null;""")
check(o.splitlines() == ["f", "0", "2", "2"], "bucket sigue privado, sin políticas antiguas, registro y rutas conservados", o)

print("== Dependencia de service_role sobre storage")
o, e, _ = psql(db, f"select count(*) from public.identidad_objeto_matricula('{CA}/{MA1}/1700000000000_Certificado de Estudios / Notas.pdf');", rol="service_role", jwt_role="service_role")
check(o == "1", "service_role: identidad_objeto_matricula lee storage.objects", o)
o, e, _ = psql(db, f"""revoke select on storage.objects from service_role;
  set local role service_role; select * from public.identidad_objeto_matricula('x');""")
check(e and e[0] == "42501", "sin SELECT en storage.objects, identidad_objeto_matricula falla (dependencia real demostrada)", e)
o, e, _ = psql(db, "revoke select on storage.buckets from service_role; set local role service_role; select public.bucket_matriculas_privado();")
check(e and e[0] == "42501", "sin SELECT en storage.buckets, bucket_matriculas_privado falla (dependencia real)", e)
o, e, _ = psql(db, "revoke usage on schema storage from service_role; set local role service_role; select public.bucket_matriculas_privado();")
check(e and e[0] == "42501", "sin USAGE en el esquema storage también falla", e)
o, e, _ = psql(db, "revoke insert, update, delete on storage.objects from service_role; set local role service_role; select count(*) from public.identidad_objeto_matricula('x');")
check(e is None, "basta con SELECT: sin INSERT/UPDATE/DELETE en storage.objects las funciones siguen funcionando", e)

print("== Secretaría: emisión y revalidación al confirmar")
T = "a" * 64
def emitir(db, user, mat, tipo="otro", sens="false", th=T):
    return psql(db, f"""select public.emitir_subida_secretaria('{mat}', '{user}', 'sec:' || encode(digest('sec|{user}', 'sha256'), 'hex'), '{th}', '{tipo}', 'application/pdf', 10, 'x.pdf', {sens})->>'resultado';""",
                rol="service_role", jwt_role="service_role", rollback=False)
o, e, _ = emitir(db, ADM_B, MA1); check(o == "no_autorizado", "admin de otro colegio no puede emitir para una matrícula ajena", o or e)
o, e, _ = emitir(db, INSP_A, MA1, "salud"); check(o == "no_autorizado", "inspectoría no puede emitir documentos sensibles", o or e)
o, e, _ = emitir(db, DOC_A, MA1); check(o == "no_autorizado", "docente no puede emitir", o or e)
o, e, _ = emitir(db, ADM_A, MA1); check(o == "ok", "admin del colegio emite", o or e)
o, e, _ = psql(db, f"select count(*) from public.reservar_subidas_secretaria('{T}', '{ADM_B}');", rol="service_role", jwt_role="service_role")
check(o == "0", "confirmar con OTRO usuario: no reserva nada", o)
o, e, _ = psql(db, f"""delete from public.user_roles where user_id = '{ADM_A}';
  set local role service_role; select count(*) from public.reservar_subidas_secretaria('{T}', '{ADM_A}');""")
check(o == "0", "si el emisor perdió el rol entre emitir y confirmar: no reserva nada (revalidación)", o)
o, e, _ = psql(db, f"""update public.colegios set activo = false where id = '{CA}';
  set local role service_role; select count(*) from public.reservar_subidas_secretaria('{T}', '{ADM_A}');""")
check(o == "0", "colegio desactivado entre emitir y confirmar: no reserva nada", o)
o, e, _ = psql(db, f"""update public.matricula_subidas_autorizadas set emitida_en = now() - interval '90 minutes', expira_en = now() - interval '1 minute' where ticket_hash = '{T}';
  set local role service_role; select count(*) from public.reservar_subidas_secretaria('{T}', '{ADM_A}');""")
check(o == "0", "autorización vencida: no reserva nada", o)
o, e, _ = psql(db, f"select ruta_final from public.reservar_subidas_secretaria('{T}', '{ADM_A}');", rol="service_role", jwt_role="service_role", rollback=False)
check(o.startswith(CA + "/postulaciones/"), "emisor con rol vigente: reserva con ruta final en SU colegio", o)
ruta = o
o, e, _ = psql(db, f"""insert into storage.objects (bucket_id, name, metadata, version) values ('matriculas', '{ruta}', '{{"eTag":"z","size":10,"mimetype":"application/pdf"}}', 'v9') returning id;""", rollback=False)
oid = o
o, e, _ = psql(db, f"""select public.registrar_documento_postulacion(s.id, '{T}', 'postulacion_publica', repeat('0',64), 10, '{oid}', 'v9', 'z')
  from public.matricula_subidas_autorizadas s where s.ticket_hash = '{T}';""", rol="service_role", jwt_role="service_role")
check(o == "sin_reserva", "registrar con el origen equivocado (público) no consume la reserva de secretaría", o or e)
o, e, _ = psql(db, f"""select public.registrar_documento_postulacion(s.id, '{T}', 'secretaria', repeat('0',64), 10, '{oid}', 'v9', 'z')
  from public.matricula_subidas_autorizadas s where s.ticket_hash = '{T}';
  reset role; select d.colegio_id, d.archivo_path = '{ruta}', d.origen from public.matricula_documentos d where d.archivo_path = '{ruta}';""",
  rol="service_role", jwt_role="service_role")
check(o.splitlines()[0] == "registrado" and o.splitlines()[1] == f"{CA}|t|secretaria", "registro final en el colegio de la matrícula, origen secretaria", o or e)

print("== M1b se detiene si service_role no tiene los privilegios que usan los flujos (0b)")
for priv, tabla in [("select", "storage.objects"), ("insert", "public.documento_accesos"), ("update", "public.matricula_subidas_autorizadas")]:
    dbx = "t_m1b_priv"; clonar("pre_m1b", dbx)
    psql(dbx, f"revoke {priv} on {tabla} from service_role;", rollback=False)
    rc, err = archivo(dbx, M1B)
    o, e, _ = psql(dbx, "select public from storage.buckets where id='matriculas';")
    check(rc != 0 and o == "t" and err and "service_role no tiene" in err and tabla in err,
          f"sin {priv.upper()} en {tabla}: M1b aborta, nombra la carencia y el bucket no cambia", f"rc={rc} {o} {err}")

print("== R1 desplegado ANTES de M1b (estado real: M1a + corrección de aprobar)")
P = "pre_m1b"
o, e, _ = psql(P, "select modo from public.portal_matricula_control where id = 1;", rol="service_role", jwt_role="service_role")
check(o == "activo", "portal_matricula_control legible por service_role (modo mantenimiento de R1)", o or e)
o, e, _ = psql(P, f"""select id, matricula_id, colegio_id, sensible, archivo_path, nombre_archivo, origen, integridad, objeto_id, objeto_version, etag, tamano_bytes
  from public.matricula_documentos where id = 'dddddddd-0000-0000-0000-000000000001';""", rol="service_role", jwt_role="service_role")
c = o.split("|") if o else []
check(e is None and len(c) == 12 and c[2] == CA and c[6] == "legado" and c[4] == "",
      "todas las columnas que lee la descarga firmada existen; documento legado con colegio y origen 'legado', aún sin archivo_path", o or e)
o, e, _ = psql(P, f"""insert into public.documento_accesos (documento_id, colegio_id, user_id, sensible, resultado, url_expira_en)
  values ('dddddddd-0000-0000-0000-000000000001', '{CA}', '{ADM_A}', false, 'url_emitida', now() + interval '60 seconds') returning resultado;""",
  rol="service_role", jwt_role="service_role")
check(o == "url_emitida", "documento_accesos acepta el registro previo a la firma, con los valores de R1", o or e)
for r in ("denegado", "integridad_fallida"):
    o, e, _ = psql(P, f"""insert into public.documento_accesos (documento_id, colegio_id, user_id, sensible, resultado)
      values ('dddddddd-0000-0000-0000-000000000001', '{CA}', '{ADM_A}', false, '{r}') returning 1;""", rol="service_role", jwt_role="service_role")
    check(o == "1", f"documento_accesos acepta resultado '{r}'", o or e)
o, e, _ = psql(P, f"""update public.matricula_documentos set integridad = 'faltante', integridad_verificada_en = now()
  where id = 'dddddddd-0000-0000-0000-000000000001' returning integridad;""", rol="service_role", jwt_role="service_role")
check(o == "faltante", "service_role puede marcar integridad (lo hace R1 ante discrepancia); el trigger de M1a lo permite", o or e)
o, e, _ = psql(P, f"update public.matriculas set motivo_observacion_publico = 'Falta certificado' where id = '{MA1}' returning 1;")
check(o == "1", "columna motivo_observacion_publico (que escribe la ficha de R1) existe tras M1a", o or e)
o, e, _ = psql(P, f"""select public.emitir_subida_secretaria('{MA1}', '{ADM_A}', 'sec:' || encode(digest('x', 'sha256'), 'hex'), repeat('b', 64), 'otro',
  'application/pdf', 10, 'x.pdf', false)->>'resultado';""", rol="service_role", jwt_role="service_role")
check(o == "documentos_no_disponibles", "antes de M1b la subida de secretaría queda desactivada sola (bucket aún público): falla cerrada, sin efectos", o or e)
o, e, _ = psql(P, f"select count(*) from public.identidad_objeto_matricula('{CA}/{MA1}/1700000000000_Certificado de Estudios / Notas.pdf');", rol="service_role", jwt_role="service_role")
check(o == "1", "identidad_objeto_matricula funciona antes de M1b", o or e)

print("== Señal para el formulario público (bucket_matriculas_privado como service_role)")
o, e, _ = psql("pre_m1b", "select public.bucket_matriculas_privado();", rol="service_role", jwt_role="service_role")
check(o == "f", "antes de M1b: false (el formulario sigue ofreciendo la subida antigua)", o or e)
o, e, _ = psql("t_m1b", "select public.bucket_matriculas_privado();", rol="service_role", jwt_role="service_role")
check(o == "t", "después de M1b: true (el formulario oculta la subida y deriva a Secretaría)", o or e)

print("== Secretaría: el registro vuelve a validar el rol (segunda revalidación)")
dbr = "t_sec_rol"; clonar("t_m1b", dbr)
T2 = "c" * 64
o, e, _ = psql(dbr, f"""select public.emitir_subida_secretaria('{MA1}', '{UTP_A}', 'sec:' || encode(digest('u', 'sha256'), 'hex'), '{T2}', 'otro',
  'application/pdf', 10, 'x.pdf', false)->>'resultado';""", rol="service_role", jwt_role="service_role", rollback=False)
o, e, _ = psql(dbr, f"select ruta_final from public.reservar_subidas_secretaria('{T2}', '{UTP_A}');", rol="service_role", jwt_role="service_role", rollback=False)
ruta2 = o
o, e, _ = psql(dbr, f"""insert into storage.objects (bucket_id, name, metadata, version) values ('matriculas', '{ruta2}', '{{"eTag":"q","size":10,"mimetype":"application/pdf"}}', 'v1') returning id;""", rollback=False)
oid2 = o
psql(dbr, f"delete from public.user_roles where user_id = '{UTP_A}';", rollback=False)
o, e, _ = psql(dbr, f"""select public.registrar_documento_postulacion(s.id, '{T2}', 'secretaria', repeat('0',64), 10, '{oid2}', 'v1', 'q')
  from public.matricula_subidas_autorizadas s where s.ticket_hash = '{T2}';
  reset role; select estado, motivo from public.matricula_subidas_autorizadas where ticket_hash = '{T2}';
  select count(*) from public.matricula_documentos where archivo_path = '{ruta2}';""", rol="service_role", jwt_role="service_role")
check(o.splitlines() == ["rechazado", "anulada|rol_revocado", "0"], "rol retirado entre reservar y registrar: rechazado, anulada (rol_revocado), sin documento", o or e)

print()
print(f"RESULTADO: {'OK' if not fallos else str(len(fallos)) + ' FALLOS'}")
sys.exit(1 if fallos else 0)
