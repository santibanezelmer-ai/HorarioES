# Prueba SEMÁNTICA de M1c sobre PostgreSQL 16 LOCAL (nunca producción).
# Parte de la base "r2" (M1a + aprobar_matricula + M1b, preparada con
# supabase/tests/integracion/preparar.sh) y le agrega los restos anteriores a M1c descritos en v7:
# RPC antigua ejecutable por anon, política INSERT anónima en matriculas, privilegio por columna
# de anon y la política de INSERT del personal.
# Uso (como root): python3 supabase/tests/semantica/test_m1c.py "$PWD"
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from pg import psql, archivo, clonar
REPO = sys.argv[1]
M1C = REPO + "/supabase/migrations/20261201120200_fase1c_cierre_anonimo.sql"
CA, MA1 = "aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-3333-0000-0000-000000000001"
PA, ADM_A = "aaaaaaaa-1111-0000-0000-000000000001", "00000000-0000-0000-0000-00000000000a"
fallos = []
def check(c, m, x=""):
    print(("PASS " if c else "FAIL ") + m + (f"  [{x}]" if (x and not c) else ""))
    if not c: fallos.append(m)

RESTOS = f"""
create function public.consultar_seguimiento_matricula(p_codigo text, p_rut text)
returns json language sql security definer set search_path = public as $$ select '{{}}'::json $$;
grant execute on function public.consultar_seguimiento_matricula(text, text) to anon, authenticated;
create policy "Public can insert matriculas" on public.matriculas for insert to anon with check (true);
create policy "Anon lee matriculas" on public.matriculas for select to anon using (true);
create policy "Staff inserta matriculas" on public.matriculas for insert to authenticated
  with check (exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.colegio_id = matriculas.colegio_id));
create policy "Staff lee matriculas" on public.matriculas for select to authenticated using (true);
grant select (codigo_seguimiento) on public.matriculas to anon;
grant insert on public.matricula_documentos to authenticated;
"""

clonar("r2", "m1c_base")
o, e, _ = psql("m1c_base", RESTOS, rollback=False)
check(e is None, "restos previos a M1c creados en la réplica", e)
o, e, _ = psql("m1c_base", f"insert into public.matriculas (colegio_id, periodo_id) values ('{CA}', '{PA}') returning 1;", rol="anon")
check(o == "1", "ANTES de M1c: anon podía insertar matrículas directamente (vulnerabilidad reproducida)", o or e)

print("== Requisitos")
clonar("m1b", "m1c_sin_m1b")   # solo M1a
rc, err = archivo("m1c_sin_m1b", M1C)
check(rc != 0 and err and "M1b no está aplicada" in err, "sin M1b: se detiene sin aplicar nada", err)

print("== Aplicación")
db = "m1c"; clonar("m1c_base", db)
rc, err = archivo(db, M1C); check(rc == 0, "M1c se aplica sin errores", err)
rc, err = archivo(db, M1C); check(rc == 0, "M1c es idempotente (segunda ejecución sin errores)", err)

print("== RPC antigua")
for r in ("anon", "authenticated"):
    o, e, _ = psql(db, "select public.consultar_seguimiento_matricula('X', 'Y');", rol=r, sub=ADM_A)
    check(e and e[0] == "42501", f"{r}: ya no puede ejecutar consultar_seguimiento_matricula", e)
o, e, _ = psql(db, "select count(*) from pg_proc where proname = 'consultar_seguimiento_matricula';")
check(o == "1", "la función no se borra (solo se revoca)", o)

print("== anon sin acceso directo")
o, e, _ = psql(db, f"insert into public.matriculas (colegio_id, periodo_id) values ('{CA}', '{PA}');", rol="anon")
check(e and e[0] == "42501", "anon: no puede insertar matrículas", e)
o, e, _ = psql(db, "select codigo_seguimiento from public.matriculas limit 1;", rol="anon")
check(e and e[0] == "42501", "anon: no puede leer matrículas (ni la columna concedida antes)", e)
o, e, _ = psql(db, f"insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values ('{MA1}','x','x','https://x');", rol="anon")
check(e and e[0] == "42501", "anon: no puede insertar documentos", e)
o, e, _ = psql(db, "select count(*) from pg_policies where schemaname='public' and tablename in ('matriculas','matricula_documentos') and roles = array['anon']::name[];")
check(o == "0", "las políticas dirigidas solo a anon se eliminaron", o)

print("== El personal conserva lo que usa")
o, e, _ = psql(db, f"insert into public.matriculas (colegio_id, periodo_id) values ('{CA}', '{PA}') returning 1;", rol="authenticated", sub=ADM_A)
check(o == "1", "secretaría (authenticated) sigue creando matrículas desde /matricula", o or e)
o, e, _ = psql(db, "select count(*) from pg_policies where schemaname='public' and tablename='matriculas' and policyname in ('Staff inserta matriculas','Staff lee matriculas');")
check(o == "2", "las políticas del personal se conservan", o)
o, e, _ = psql(db, f"insert into public.matricula_documentos (matricula_id, tipo_documento, nombre_archivo, archivo_url) values ('{MA1}','x','x','https://x');", rol="authenticated", sub=ADM_A)
check(e and e[0] == "42501", "authenticated: ya no inserta documentos directamente (usa el circuito D16)", e)
o, e, _ = psql(db, "select has_column_privilege('authenticated','public.matricula_documentos','estado','UPDATE'), has_column_privilege('authenticated','public.matricula_documentos','observacion','UPDATE'), has_table_privilege('authenticated','public.matricula_documentos','SELECT');")
check(o == "t|t|t", "authenticated conserva SELECT y UPDATE de estado/observación en documentos (M1a)", o)

print("== No reabre nada ni repite M1a/M1b")
o, e, _ = psql(db, "select public from storage.buckets where id='matriculas'; select count(*) from pg_policies where schemaname='storage' and (coalesce(qual,'') ilike '%matriculas%' or coalesce(with_check,'') ilike '%matriculas%');")
check(o.splitlines() == ["f", "0"], "bucket sigue privado y sin políticas de matriculas", o)
o, e, _ = psql(db, """select has_function_privilege('anon','public.crear_postulacion_publica(text,text,text,jsonb,jsonb)','execute'),
  has_function_privilege('service_role','public.crear_postulacion_publica(text,text,text,jsonb,jsonb)','execute'),
  has_function_privilege('anon','public.aprobar_matricula(uuid,uuid,uuid)','execute');""")
check(o == "f|t|f", "funciones del circuito: solo service_role; aprobar_matricula sigue cerrada a anon", o)
o, e, _ = psql(db, "select count(*) from public.matricula_documentos_url_legada;")
check(o == "2", "los datos de M1b (conversión de URLs) no cambian", o)

print("== Verificación interna de M1c")
db2 = "m1c_trampa"; clonar("m1c_base", db2)
psql(db2, "create policy \"Docs anon y public\" on public.matricula_documentos for insert to public with check (true);", rollback=False)
rc, err = archivo(db2, M1C)
o, e, _ = psql(db2, "select has_function_privilege('anon','public.consultar_seguimiento_matricula(text,text)','execute');")
check(rc != 0 and "INSERT/ALL de matricula_documentos" in (err or "") and o == "t",
      "una política INSERT para public en documentos hace fallar la verificación y no se aplica nada", f"rc={rc} {err} {o}")

print()
print(f"RESULTADO: {'OK' if not fallos else str(len(fallos)) + ' FALLOS'}")
sys.exit(1 if fallos else 0)
