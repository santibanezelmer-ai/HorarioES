#!/usr/bin/env bash
# Pruebas de 20261215160000_calificaciones_escritura_profesor_jefe en la réplica LOCAL (sin Supabase).
# Uso: igual que correr.sh (PGHOST/PGPORT/PGUSER/PSQL locales).
# Comprueba: la guarda reconoce el texto de producción, el ÚNICO cambio de permisos es que el profesor
# jefe (cuenta 04, jefe de A2 sin bloques) puede escribir en A2 con asignaturas del colegio A, nada se
# pierde, no cambia la lectura, y el rollback deja la huella y la foto exactamente como antes.
set -uo pipefail
cd "$(dirname "$0")"
RAIZ=../../..
PSQL=${PSQL:-psql}
case "${PGHOST:-}${PGHOSTADDR:-}" in
  *supabase*|*pooler*|*amazonaws*|*.com*|*.co*|*.cl*) echo "ABORTADO: el servidor no parece local"; exit 2 ;;
esac
M150=$RAIZ/supabase/migrations/20261215150000_rendimiento_rls_calificaciones.sql
MIG=$RAIZ/supabase/migrations/20261215160000_calificaciones_escritura_profesor_jefe.sql
DOWN=$RAIZ/supabase/rollback/calificaciones_escritura_profesor_jefe_down.sql
fallos=0; oks=0; TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT; DB=calif_prueba
q() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
ok() { oks=$((oks + 1)); echo "OK     $*"; }
falla() { fallos=$((fallos + 1)); echo "FALLO  $*"; }
huella() { q -At -c "select n.nspname||'.'||p.proname||' '||md5(p.prosrc)||' '||p.prosecdef||' '||coalesce(array_to_string(p.proacl,','),'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('pg_catalog','information_schema','pc')
  union all select replace(tablename||' '||policyname||' '||permissive||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,''), E'\\n',' ') from pg_policies" | LC_ALL=C sort; }
foto() { q -At -c "select f from pc.foto_todas() f"; }

./construir.sh >/dev/null || { echo "réplica no construida"; exit 1; }
for f in 00-utilidades.sql 02-datos.sql 03-foto.sql; do q -f $f >/dev/null || exit 1; done
q -f $M150 >/dev/null || { echo "no aplica 20261215150000"; exit 1; }
[ "$(q -At -c "select md5(qual)||md5(with_check) from pg_policies where policyname='write_calificaciones'")" = "9896e845abddc12c9fb38fa628fe197c9896e845abddc12c9fb38fa628fe197c" ] \
  && ok "réplica: write_calificaciones tiene el md5 de producción (9896e845…)" || falla "md5 local ≠ producción"
H0=$(huella); foto >"$TMP/f0"; D0=$(q -At -c "select md5(string_agg(k::text, ',' order by k.id)) from public.calificaciones k")

if q -f $MIG >"$TMP/out" 2>&1; then ok "migración aplica"; else falla "migración"; grep ERROR "$TMP/out"; fi
out=$(q -f $MIG 2>&1); grep -q "ya existe" <<<"$out" && ok "segunda aplicación aborta (guarda)" || falla "guarda de doble aplicación"
foto >"$TMP/f1"
quitados=$(diff "$TMP/f0" "$TMP/f1" | grep '^< ' | wc -l)
echo "       líneas de la foto que cambian: $quitados de $(wc -l <"$TMP/f0")"
# Cada cambio debe ser: misma línea, de «0»/«err:42501» a «ok», cuenta 04, operación U/D/M/I, todo en curso A2 del colegio A.
diff <(sed 's/ [^ ]*$//' "$TMP/f0") <(sed 's/ [^ ]*$//' "$TMP/f1") >/dev/null && ok "mismas operaciones probadas (solo cambia el resultado)" || falla "la foto cambió de forma"
paste -d'\n' "$TMP/f0" "$TMP/f1" | paste - - | awk -F'\t' '$1 != $2' >"$TMP/cambios"
# Cambios admitidos: (a) denegado → «ok»; (b) mover una nota de A2 a otro destino: «0» (la fila no era
# modificable) → «err:42501» (la fila ya es modificable, pero el destino lo rechaza WITH CHECK): sigue denegado.
malos=$(awk -F'\t' '{n=split($1,a," "); m=split($2,b," "); r0=a[n]; r=b[m]; den=(r0=="0"||r0 ~ /^err/);
  if ($2 !~ /^04 / || $2 ~ /^04 S / || !den || !(r=="ok" || (r0=="0" && r=="err:42501" && $2 ~ /^04 M /))) print}' "$TMP/cambios")
[ -z "$malos" ] && ok "todo cambio es de la cuenta 04 (profesor jefe): denegado → ok, o mover fuera de A2 sigue denegado" || { falla "cambios fuera de lo previsto"; echo "$malos" | head; }
fuera=$(cut -f2 "$TMP/cambios" | grep ' ok$' | grep -v -E '^04 (U|D) calif:A2/' | grep -v -E '^04 (M|I) .*colegio:Colegio A\|curso:A2\|asig:(Matemática|Lenguaje|Historia) ok$' || true)
[ -z "$fuera" ] && ok "solo filas y destinos del curso A2, colegio A, asignaturas del colegio A" || { falla "cambios fuera de A2/colegio A"; echo "$fuera" | head; }
grep -c '' "$TMP/cambios" | sed 's/^/       cambios: /'
cut -f2 "$TMP/cambios" | awk '{print $2, $NF}' | sort | uniq -c | sed 's/^/       /'
# Asignaturas de A2 que la cuenta 04 ahora puede insertar
grep -E '^04 I colegio:Colegio A\|curso:A2' "$TMP/f1" | sed 's/^/       /'
grep -E '^04 I .*(curso:A1|curso:A3|curso:B1|Colegio B)' "$TMP/f1" | grep -c ' ok$' | sed 's/^/       04 inserts ok fuera de A2: /'
[ "$(grep -E '^04 I .*(curso:A1|curso:A3|curso:B1|Colegio B|asig:(Mat-B|Len-B))' "$TMP/f1" | grep -c ' ok$')" = "0" ] && ok "04 sigue sin poder escribir en otros cursos, otro colegio ni asignaturas de otro colegio" || falla "04 escribe fuera de su curso"
[ "$(grep '^04 S ' "$TMP/f0" | md5sum)" = "$(grep '^04 S ' "$TMP/f1" | md5sum)" ] && ok "lectura sin cambios" || falla "lectura cambió"
[ "$(q -At -c "select md5(string_agg(k::text, ',' order by k.id)) from public.calificaciones k")" = "$D0" ] && ok "datos sin cambios" || falla "datos"

if q -f $DOWN >"$TMP/out" 2>&1; then ok "rollback aplica"; else falla "rollback"; grep ERROR "$TMP/out"; fi
[ "$(huella)" = "$H0" ] && ok "huella tras rollback = antes (funciones, permisos, políticas)" || falla "huella tras rollback"
foto >"$TMP/f2"; diff -q "$TMP/f0" "$TMP/f2" >/dev/null && ok "foto tras rollback = antes" || falla "foto tras rollback"
out=$(q -f $DOWN 2>&1); grep -q "no existe" <<<"$out" && ok "segundo rollback aborta (guarda)" || falla "guarda de doble rollback"
q -c "alter policy write_calificaciones on public.calificaciones using (private.can_edit((select auth.uid()), colegio_id))" >/dev/null
out=$(q -f $MIG 2>&1); hx=$(huella | grep -c claves_jefatura_escritura)
grep -q "no es la versión esperada" <<<"$out" && [ "$hx" = "0" ] && ok "aborta sin cambios si write_calificaciones no es la de producción" || falla "guarda de versión"
echo
if [ "$fallos" -eq 0 ]; then echo "RESULTADO: OK ($oks comprobaciones)"; else echo "RESULTADO: $fallos FALLOS ($oks OK)"; exit 1; fi
