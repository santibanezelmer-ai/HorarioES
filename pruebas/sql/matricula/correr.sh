#!/usr/bin/env bash
# Pruebas de las migraciones de matrícula en una réplica LOCAL de PostgreSQL (sin costo).
# NUNCA apuntar a Supabase: crea y borra la base local "matricula_prueba" y se niega a correr si
# PGHOST/PGHOSTADDR parecen remotos.
#
# Uso:  PGHOST=/ruta/al/socket PGPORT=54998 PGUSER=postgres pruebas/sql/matricula/correr.sh
#       (PSQL=/usr/lib/postgresql/16/bin/psql si psql no está en el PATH)
#
# Secuencia:
#   réplica (00) → funciones c1_rls (extraídas de docs/seguridad/c1-rls) → cadena REAL de
#   migraciones del repo (050, 120000, 120100, 120200) → políticas de producción (02) → 174847 →
#   huellas: cada función (md5 de prosrc) y cada política igual a producción →
#   datos ficticios → matrices del estado actual (comun + antes) →
#   20261215120000: guarda con perfiles sin rol (aborta sin cambios) → aplica → guarda de doble
#   aplicación → matrices (comun + despues) → rollback → huella = estado inicial →
#   guarda de doble rollback → matrices del estado actual otra vez.
set -uo pipefail
cd "$(dirname "$0")"
RAIZ=../../..
PSQL=${PSQL:-psql}
DB=matricula_prueba
case "${PGHOST:-}${PGHOSTADDR:-}" in
  *supabase*|*pooler*|*amazonaws*|*.com*|*.co*|*.cl*) echo "ABORTADO: el servidor no parece local"; exit 2 ;;
esac
fallos=0; oks=0
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

q() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
paso() { echo; echo "══ $*"; }
ok() { oks=$((oks + 1)); echo "OK     $*"; }
falla() { fallos=$((fallos + 1)); echo "FALLO  $*"; }
cargar() { # cargar <archivo>
  if q -f "$1" >"$TMP/out" 2>&1; then ok "carga $(basename "$1")"
  else falla "carga $1"; grep -E "ERROR|LINE" "$TMP/out" | head -5; echo "RESULTADO: no se pudo armar la réplica"; exit 1; fi
}
huella() { huella_texto | md5sum | cut -d' ' -f1; }
huella_texto() { # esquema completo, sin datos: funciones (cuerpo y permisos), políticas y triggers
  q -At -c "select 'f '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(p.prosrc)||' '||coalesce(array_to_string(p.proacl,','),'')
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','matricula_priv','c1_rls')
    union all select replace('p '||schemaname||'.'||tablename||' '||policyname||' '||permissive||' '||cmd||' '||array_to_string(roles,',')||' '||coalesce(qual,'')||' '||coalesce(with_check,''), E'\\n', ' ') from pg_policies
    union all select 't '||tgrelid::regclass::text||' '||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
    union all select 'r '||c.oid::regclass::text||' '||coalesce(array_to_string(c.relacl,','),'')||' rls='||c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('public','private','matricula_priv')" | LC_ALL=C sort
}
matriz() { # matriz <archivo>: cada comprobación debe terminar en OK
  local out n_ok n_falla n_total
  out=$(q -At -f "$1" 2>&1 | grep -v -E '^(BEGIN|ROLLBACK|SET|RESET)$|^$')
  n_total=$(grep -c -E "^select prueba\.(chk|err)\(" "$1")
  n_ok=$(grep -c "^OK  " <<<"$out"); n_falla=$(grep -c -E "FALLO|ERROR" <<<"$out")
  if [ "$n_falla" -eq 0 ] && [ "$n_ok" -eq "$n_total" ]; then ok "$1: $n_ok/$n_total comprobaciones"
  else falla "$1: $n_ok/$n_total OK"; grep -E "FALLO|ERROR" <<<"$out"; fi
  [ -n "${DETALLE:-}" ] && grep "^OK  " <<<"$out" | sed 's/^/         /'
}
debe_abortar() { # debe_abortar <archivo> <texto del error>
  local antes out; antes=$(huella); out=$(q -f "$1" 2>&1)
  if [ $? -ne 0 ] && grep -q "$2" <<<"$out" && [ "$(huella)" = "$antes" ]; then ok "$(basename "$1") aborta sin cambios: «$2»"
  else falla "$(basename "$1") debía abortar con «$2»"; echo "$out" | grep -E "ERROR|NOTICE" | tail -3; fi
}
comparar_huellas() { # funciones y políticas iguales a producción
  local f h l n_ok=0 n_mal=0
  q -At -f huella-funciones.sql >"$TMP/local"
  while read -r linea; do
    h=${linea##* }; f=${linea% *}
    l=$(grep -F "$f " "$TMP/local" | awk '{print $NF}')
    if [ "$l" = "$h" ]; then n_ok=$((n_ok + 1)); else n_mal=$((n_mal + 1)); echo "       distinta: $f"; fi
  done < huellas-produccion.txt
  [ "$n_mal" -eq 0 ] && ok "funciones idénticas a producción (md5 de prosrc): $n_ok/$n_ok" || falla "funciones distintas de producción: $n_mal"
  if q -At -f huella-politicas.sql | diff -q - huellas-politicas-produccion.txt >/dev/null; then
    ok "políticas de matriculas/matricula_correcciones/matricula_aprobadores idénticas a producción"
  else falla "políticas distintas de producción"; q -At -f huella-politicas.sql; fi
}

paso "Réplica local"
"$PSQL" -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" || exit 2
cargar 00-base.sql
C1=$RAIZ/docs/seguridad/c1-rls
{ sed -n '236,338p' $C1/01-migracion-correctiva.sql; sed -n '351,379p' $C1/01-migracion-correctiva.sql
  sed -n '113,117p' $C1/04-correccion-has-any-role.sql; } >"$TMP/01-c1-rls.sql"
cargar "$TMP/01-c1-rls.sql"
for m in 20261201120050_aprobar_matricula_autorizada 20261211120000_matricula_estado_verificada \
         20261211120100_matricula_oficializacion 20261211120200_matricula_correcciones; do
  cargar $RAIZ/supabase/migrations/$m.sql
done
cargar 02-politicas.sql
cargar $RAIZ/supabase/migrations/20261214174847_matricula_ingreso_docentes.sql
comparar_huellas
cargar 03-datos.sql
cargar 04-prueba.sql
H0=$(huella); huella_texto >"$TMP/h0"; echo "huella inicial: $H0"

paso "Estado actual de producción (sin 20261215120000)"
matriz 12-comun.sql; matriz 10-antes.sql

MIG=$RAIZ/supabase/migrations/20261215120000_cierre_seguridad_matricula.sql
DOWN=$RAIZ/supabase/rollback/cierre_seguridad_matricula_down.sql
paso "20261215120000: guardas y aplicación"
debe_abortar $MIG "perfil(es) con colegio sin rol"
# Remediación previa que exige la guarda (en producción hoy hay 0 casos): limpiar el perfil.
q -c "update public.profiles set colegio_id = null where user_id in (prueba.u(10), prueba.u(12))" >/dev/null
if q -f $MIG >"$TMP/out" 2>&1; then ok "aplica 20261215120000"; else falla "aplica 20261215120000"; grep ERROR "$TMP/out"; fi
H1=$(huella)
debe_abortar $MIG "ya existe: la migración parece aplicada"
# Después de aplicarla vuelve a aparecer el caso (p. ej. se retira el rol y el perfil conserva el colegio).
q -c "update public.profiles set colegio_id = prueba.c('a') where user_id in (prueba.u(10), prueba.u(12))" >/dev/null
comparar_huellas_politicas() { q -At -f huella-politicas.sql | diff -q - huellas-politicas-produccion.txt >/dev/null && ok "la migración no altera políticas" || falla "la migración alteró políticas"; }
comparar_huellas_politicas

paso "Con 20261215120000"
matriz 12-comun.sql; matriz 11-despues.sql

paso "Rollback"
if q -f $DOWN >"$TMP/out" 2>&1; then ok "rollback aplicado (verifica md5 de producción)"; else falla "rollback"; grep ERROR "$TMP/out"; fi
[ "$(huella)" = "$H0" ] && ok "huella tras rollback = estado inicial (funciones, permisos, políticas, triggers)" || { falla "huella tras rollback ≠ inicial"; huella_texto | diff "$TMP/h0" - | head -10; }
comparar_huellas
debe_abortar $DOWN "no está aplicada o ya se revirtió"
matriz 12-comun.sql; matriz 10-antes.sql

paso "Reaplicación tras el rollback"
q -c "update public.profiles set colegio_id = null where user_id in (prueba.u(10), prueba.u(12))" >/dev/null
if q -f $MIG >"$TMP/out" 2>&1 && [ "$(huella)" = "$H1" ]; then ok "reaplicación deja la misma huella que la primera vez"; else falla "reaplicación"; grep ERROR "$TMP/out"; fi

MIG2=$RAIZ/supabase/migrations/20261215130000_matricula_asignacion_docente.sql
DOWN2=$RAIZ/supabase/rollback/matricula_asignacion_docente_down.sql
paso "20261215130000: asignación de fichas a docentes (guardas y aplicación)"
H2=$(huella); huella_texto >"$TMP/h2"
debe_abortar $DOWN2 "no está aplicada o ya se revirtió"
# Guarda de la política: si matriculas_gestion_lectura no es la de producción, no se aplica nada.
q -c "alter policy matriculas_gestion_lectura on public.matriculas using (matricula_priv.puede_verificar(colegio_id))" >/dev/null
debe_abortar $MIG2 "matriculas_gestion_lectura no es la versión esperada"
q -c "alter policy matriculas_gestion_lectura on public.matriculas using (matricula_priv.puede_verificar(colegio_id) or id = any ((select c1_rls.c1_mis_matriculas())::uuid[]) or matricula_priv.es_docente_que_ingreso(colegio_id, ingresada_por))" >/dev/null
[ "$(huella)" = "$H2" ] && ok "política restaurada tras probar la guarda" || falla "la política no quedó igual tras probar la guarda"
if q -f $MIG2 >"$TMP/out" 2>&1; then ok "aplica 20261215130000"; else falla "aplica 20261215130000"; grep ERROR "$TMP/out"; fi
H3=$(huella)
debe_abortar $MIG2 "ya existe: la migración parece aplicada"
# Solo cambian: la tabla nueva (con su política y trigger), las 3 funciones nuevas, la política de
# lectura de matrículas y la política nueva de cursos.
cambios=$(huella_texto | diff "$TMP/h2" - | grep -E '^[<>]' | grep -v -E 'matricula_docentes_asignados|es_docente_asignado|validar_asignacion_docente|matriculas_gestion_lectura|es_curso_de_ficha_asignada|cursos_ficha_asignada' || true)
[ -z "$cambios" ] && ok "la migración solo agrega la asignación, amplía la lectura de matrículas y agrega la de cursos asignados" || { falla "cambios inesperados"; echo "$cambios" | head; }
[ "$(huella_texto | diff "$TMP/h2" - | grep -c '^< ')" = "1" ] && ok "de lo existente solo se reemplaza 1 línea (matriculas_gestion_lectura)" || falla "se reemplazó más de una línea existente"

paso "Con 20261215130000"
matriz 12-comun.sql; matriz 11-despues.sql; matriz 13-asignacion.sql

paso "Rollback de 20261215130000"
if q -f $DOWN2 >"$TMP/out" 2>&1; then ok "rollback aplicado (verifica la política original)"; else falla "rollback 20261215130000"; grep ERROR "$TMP/out"; fi
[ "$(huella)" = "$H2" ] && ok "huella tras rollback = estado previo (sin tabla, funciones ni cambios de política)" || { falla "huella tras rollback ≠ previa"; huella_texto | diff "$TMP/h2" - | head -10; }
comparar_huellas_politicas
debe_abortar $DOWN2 "no está aplicada o ya se revirtió"
matriz 12-comun.sql
if q -f $MIG2 >"$TMP/out" 2>&1 && [ "$(huella)" = "$H3" ]; then ok "reaplicación deja la misma huella"; else falla "reaplicación 20261215130000"; grep ERROR "$TMP/out"; fi

MIG3=$RAIZ/supabase/migrations/20261215140000_rendimiento_rls_indices.sql
DOWN3=$RAIZ/supabase/rollback/rendimiento_rls_indices_down.sql
indices() { q -At -c "select indexrelid::regclass::text from pg_index x join pg_class c on c.oid=x.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' order by 1"; }
paso "20261215140000: rendimiento (auth.uid() envuelto en RLS + índices de FK)"
H4=$(huella); huella_texto >"$TMP/h4"; indices >"$TMP/i4"
debe_abortar $DOWN3 "no está aplicada o ya se revirtió"
if q -f $MIG3 >"$TMP/out" 2>&1; then ok "aplica 20261215140000 ($(grep -o 'rendimiento: .*' "$TMP/out"))"; else falla "aplica 20261215140000"; grep ERROR "$TMP/out"; fi
H5=$(huella)
debe_abortar $MIG3 "ya existe: la migración parece aplicada"
n=$(q -At -c "select count(*) from pg_policies where schemaname='public' and regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''), '\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)', '', 'g') ~ 'auth\.(uid|jwt|role)\(\)'")
[ "$n" = "0" ] && ok "ninguna política conserva auth.uid() sin envolver" || falla "$n políticas sin envolver"
# Solo cambia el texto de USING/WITH CHECK: nombre, tabla, tipo, comando y roles idénticos.
meta() { q -At -c "select tablename||' '||policyname||' '||permissive||' '||cmd||' '||array_to_string(roles,',') from pg_policies order by 1"; }
diff <(huella_texto | grep '^p ' | awk '{print $2,$3}' | sort) <(grep '^p ' "$TMP/h4" | awk '{print $2,$3}' | sort) >/dev/null && ok "mismas políticas (tabla y nombre)" || falla "cambió el conjunto de políticas"
cambios=$(huella_texto | diff "$TMP/h4" - | grep -E '^[<>] ' | grep -v -E '^[<>] p ' || true)
[ -z "$cambios" ] && ok "funciones, permisos y triggers sin cambios" || { falla "cambios fuera de políticas"; echo "$cambios" | head; }
huella_texto | grep '^p ' | sed -E 's/\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)/auth.\1()/g' | LC_ALL=C sort >"$TMP/p5n"
grep '^p ' "$TMP/h4" | sed -E 's/\( SELECT auth\.(uid|jwt|role)\(\) AS (uid|jwt|role)\)/auth.\1()/g' | LC_ALL=C sort >"$TMP/p4n"
diff -q "$TMP/p4n" "$TMP/p5n" >/dev/null && ok "quitando el envoltorio, cada política es idéntica a la anterior (tipo, comando, roles, expresión)" || { falla "las políticas difieren más allá del envoltorio"; diff "$TMP/p4n" "$TMP/p5n" | head -6; }

paso "Con 20261215140000 (mismo comportamiento de acceso)"
matriz 12-comun.sql; matriz 11-despues.sql; matriz 13-asignacion.sql

paso "Rollback de 20261215140000"
if q -f $DOWN3 >"$TMP/out" 2>&1; then ok "rollback aplicado (cada política verificada contra su texto original)"; else falla "rollback 20261215140000"; grep ERROR "$TMP/out"; fi
[ "$(huella)" = "$H4" ] && ok "huella tras rollback = estado previo" || { falla "huella tras rollback ≠ previa"; huella_texto | diff "$TMP/h4" - | head -10; }
indices | diff -q - "$TMP/i4" >/dev/null && ok "índices tras rollback = estado previo" || falla "índices distintos tras rollback"
debe_abortar $DOWN3 "no está aplicada o ya se revirtió"
matriz 12-comun.sql; matriz 13-asignacion.sql
if q -f $MIG3 >"$TMP/out" 2>&1 && [ "$(huella)" = "$H5" ]; then ok "reaplicación deja la misma huella"; else falla "reaplicación 20261215140000"; grep ERROR "$TMP/out"; fi

echo
if [ "$fallos" -eq 0 ]; then echo "RESULTADO: OK ($oks comprobaciones)"; else echo "RESULTADO: $fallos FALLOS ($oks OK)"; exit 1; fi
