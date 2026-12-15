#!/usr/bin/env bash
# Pruebas de 20261215150000_rendimiento_rls_calificaciones en una réplica LOCAL (sin costo, sin
# Supabase). Se niega a correr contra hosts remotos.
#
# Uso:  PGHOST=/ruta/al/socket PGPORT=54998 PGUSER=postgres PSQL=/usr/lib/postgresql/16/bin/psql \
#         pruebas/sql/calificaciones/correr.sh
#       MEDIR=0 omite las mediciones de rendimiento (más rápido).
#
# 1. Réplica con funciones y políticas idénticas a producción (md5) + 27 cuentas ficticias.
# 2. Foto completa de acceso (SELECT / UPDATE / DELETE / mover / INSERT) por cuenta → resumen
#    comparado con resumen-esperado.txt (revisado a mano).
# 3. Guardas de la migración (abortan sin cambios), aplicación, guarda de doble aplicación.
# 4. Foto después = foto antes (línea por línea). Mutantes: 3 debilitamientos deliberados que la foto
#    debe detectar (prueba de que la comparación es sensible).
# 5. Rollback: huella = producción, foto = antes, guarda de doble rollback, reaplicación.
# 6. Escala de producción: huella de acceso antes = después; mediciones antes/después (secuencial y
#    concurrente) y planes EXPLAIN ANALYZE en resultados/.
set -uo pipefail
cd "$(dirname "$0")"
RAIZ=../../..
PSQL=${PSQL:-psql}
case "${PGHOST:-}${PGHOSTADDR:-}" in
  *supabase*|*pooler*|*amazonaws*|*.com*|*.co*|*.cl*) echo "ABORTADO: el servidor no parece local"; exit 2 ;;
esac
MIG=$RAIZ/supabase/migrations/20261215150000_rendimiento_rls_calificaciones.sql
DOWN=$RAIZ/supabase/rollback/rendimiento_rls_calificaciones_down.sql
fallos=0; oks=0
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
DB=calif_prueba
q() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
paso() { echo; echo "══ $*"; }
ok() { oks=$((oks + 1)); echo "OK     $*"; }
falla() { fallos=$((fallos + 1)); echo "FALLO  $*"; }
huella() { q -At -c "select 'f '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(p.prosrc)||' '||p.prosecdef||' '||coalesce(array_to_string(p.proacl,','),'')
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('pg_catalog','information_schema','pc')
    union all select replace('p '||schemaname||'.'||tablename||' '||policyname||' '||permissive||' '||cmd||' '||array_to_string(roles,',')||' '||coalesce(qual,'')||' '||coalesce(with_check,''), E'\\n', ' ') from pg_policies
    union all select 'n '||nspname||' '||coalesce(array_to_string(nspacl,','),'') from pg_namespace where nspname not like 'pg\\_%'
    union all select 'r '||c.oid::regclass::text||' '||coalesce(array_to_string(c.relacl,','),'')||' rls='||c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','v') and n.nspname not in ('pg_catalog','information_schema','pc')" | LC_ALL=C sort; }
datos() { q -At -c "select md5(string_agg(t, ',' order by t)) from (select md5(k::text) t from public.calificaciones k) x"; }
foto() { q -At -c "select f from pc.foto_todas() f"; }
resumen() { # cuenta: S U D M I (cantidad de «ok» por tipo de operación)
  q -At -c "select lpad(n::text,2,'0')||' S='||count(*) filter (where f like 'S %')||' U='||count(*) filter (where f like 'U % ok')
              ||' D='||count(*) filter (where f like 'D % ok')||' M='||count(*) filter (where f like 'M % ok')||' I='||count(*) filter (where f like 'I % ok')
            from generate_series(1,27) n, lateral pc.foto(pc.u(n)) f group by n order by n"; }
debe_abortar() { # debe_abortar <archivo> <texto>
  local antes out; antes=$(huella | md5sum); out=$(q -f "$1" 2>&1)
  if [ $? -ne 0 ] && grep -q "$2" <<<"$out" && [ "$(huella | md5sum)" = "$antes" ]; then ok "$(basename "$1") aborta sin cambios: «$2»"
  else falla "$(basename "$1") debía abortar con «$2»"; echo "$out" | grep -E "ERROR|NOTICE" | tail -3; fi
}

paso "Réplica local (funciones y políticas = producción)"
if ./construir.sh; then ok "réplica construida"; else echo "RESULTADO: no se pudo armar la réplica"; exit 1; fi
for f in 00-utilidades.sql 02-datos.sql 03-foto.sql; do q -f $f >/dev/null || { echo "FALLO carga $f"; exit 1; }; done
ok "27 cuentas ficticias, 2 colegios, 16 notas"
H0=$(huella | md5sum); huella >"$TMP/h0"; D0=$(datos)

paso "Estado actual (políticas de producción)"
foto >"$TMP/f0"; echo "       foto: $(wc -l <"$TMP/f0") comportamientos de 27 cuentas"
resumen >"$TMP/r0"
diff -q "$TMP/r0" resumen-esperado.txt >/dev/null && ok "resumen por cuenta = resumen-esperado.txt (permisos actuales documentados)" \
  || { falla "el resumen no coincide con resumen-esperado.txt"; diff resumen-esperado.txt "$TMP/r0" | head; }

paso "Guardas de la migración"
q -c "alter policy write_calificaciones on public.calificaciones using (private.can_edit((select auth.uid()), colegio_id))" >/dev/null
debe_abortar $MIG "write_calificaciones de calificaciones no es la versión esperada"
q -f <(awk '/^alter policy write_calificaciones/{p=1} p{print} p&&/;$/{exit}' $DOWN) >/dev/null
[ "$(huella | md5sum)" = "$H0" ] && ok "política restaurada tras probar la guarda" || falla "la política no quedó igual"
q -c "create or replace function private.my_docente_id(_user_id uuid, _colegio_id uuid) returns uuid language sql stable security definer set search_path to 'public' as 'select id from public.docentes where colegio_id = _colegio_id and user_id = _user_id order by id limit 1'" >/dev/null
debe_abortar $MIG "private.my_docente_id(uuid,uuid) no es la versión esperada"
q -f <(awk '/^create function private.my_docente_id/{p=1} p{print} p&&/;$/{exit}' 01-base.sql | sed 's/^create function/create or replace function/') >/dev/null
[ "$(huella | md5sum)" = "$H0" ] && ok "función restaurada tras probar la guarda" || falla "la función no quedó igual"
q -c "alter index public.docentes_user_id_colegio_unique rename to docentes_tmp" >/dev/null
debe_abortar $MIG "falta el índice único docentes_user_id_colegio_unique"
q -c "alter index public.docentes_tmp rename to docentes_user_id_colegio_unique" >/dev/null

paso "Aplicación de 20261215150000"
if q -f $MIG >"$TMP/out" 2>&1; then ok "aplica ($(grep -o 'calif_rls: .*' "$TMP/out"))"; else falla "aplica"; grep ERROR "$TMP/out"; fi
H1=$(huella | md5sum); huella >"$TMP/h1"
debe_abortar $MIG "calif_rls ya existe: la migración parece aplicada"
cambios=$(diff "$TMP/h0" "$TMP/h1" | grep -E '^[<>] ' | grep -v -E '^> (f calif_rls\.|n calif_rls )' \
          | grep -v -E '^[<>] p public\.calificaciones (members_select_calificaciones|write_calificaciones) ' || true)
[ -z "$cambios" ] && ok "solo cambian las 2 políticas reescritas y el esquema nuevo calif_rls (nada más)" || { falla "cambios inesperados"; echo "$cambios" | head; }
[ "$(diff "$TMP/h0" "$TMP/h1" | grep -c '^< ')" = "2" ] && ok "de lo existente solo se reemplazan 2 líneas (las 2 políticas)" || falla "se reemplazó más de lo previsto"
[ "$(datos)" = "$D0" ] && ok "calificaciones sin cambios de datos" || falla "cambiaron datos"
q -At -c "select policyname||' '||md5(qual)||' '||coalesce(md5(with_check),'-') from pg_policies where tablename='calificaciones' and policyname in ('members_select_calificaciones','write_calificaciones') order by 1" | sed 's/^/       md5 nuevo: /'

paso "Mismos permisos efectivos con la migración"
foto >"$TMP/f1"
if diff -q "$TMP/f0" "$TMP/f1" >/dev/null; then ok "foto idéntica: $(wc -l <"$TMP/f1") comportamientos de 27 cuentas (SELECT, UPDATE, DELETE, mover, INSERT)"
else falla "la foto cambió"; diff "$TMP/f0" "$TMP/f1" | head -20; fi

paso "Mutantes (la comparación debe detectar cualquier debilitamiento)"
mutante() { # mutante <descripción> <sql que debilita>
  local out; out=$(q -At -c "begin" -c "$2" -c "select f from pc.foto_todas() f" -c "rollback" 2>&1 | grep -v -E '^(BEGIN|ROLLBACK|ALTER POLICY|CREATE FUNCTION)$')
  local n; n=$(diff <(cat "$TMP/f0") <(echo "$out") | grep -c '^[<>]')
  [ "$n" -gt 0 ] && ok "detecta: $1 ($n diferencias, p. ej. «$(diff "$TMP/f0" <(echo "$out") | grep '^>' | head -1 | cut -c3-80)»)" || falla "NO detecta: $1"
}
POL_SEL="(select private.is_superadmin((select auth.uid()))) or colegio_id = any ((select calif_rls.colegios_lectura_total())::uuid[]) or ((curso_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_jefatura())::text[]) or (curso_id::text || '|' || asignatura_id::text || '|' || colegio_id::text) = any ((select calif_rls.claves_slot_curso())::text[]))"
mutante "lectura sin exigir rol en el colegio (ex docente con ficha y bloques)" \
  "alter policy members_select_calificaciones on public.calificaciones using ($POL_SEL)"
mutante "bloques cruzados leídos sin el RLS del usuario" \
  "create or replace function calif_rls.claves_slot_curso() returns text[] language sql stable security definer set search_path to '' as \$\$ select coalesce(array_agg(distinct c.id::text || '|' || s.asignatura_id::text || '|' || c.colegio_id::text), '{}'::text[]) from calif_rls.mis_docentes() d join public.schedule_slots s on s.colegio_id = d.colegio_id and (s.docente_id = d.docente_id or s.asistente_id = d.docente_id) join public.cursos c on c.id = s.curso_id where s.asignatura_id is not null \$\$"
mutante "escritura sin exigir rol en el colegio del perfil" \
  "alter policy write_calificaciones on public.calificaciones using ((select private.is_superadmin((select auth.uid()))) or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[]) or (colegio_id = (select private.user_colegio_id((select auth.uid()))) and (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text) = any ((select calif_rls.claves_slot_propio())::text[]))) with check ((select private.is_superadmin((select auth.uid()))) or colegio_id = any ((select calif_rls.colegios_edicion())::uuid[]) or (colegio_id = (select private.user_colegio_id((select auth.uid()))) and (colegio_id::text || '|' || curso_id::text || '|' || asignatura_id::text) = any ((select calif_rls.claves_slot_propio())::text[])))"
mutante "docente que ve todo su colegio (sin is_docente_only)" \
  "alter policy members_select_calificaciones on public.calificaciones using ((select private.is_superadmin((select auth.uid()))) or colegio_id = any ((select calif_rls.colegios_con_rol())::uuid[]))"
[ "$(huella | md5sum)" = "$H1" ] && ok "los mutantes se probaron dentro de transacciones revertidas" || falla "un mutante dejó cambios"

paso "Rollback"
if q -f $DOWN >"$TMP/out" 2>&1; then ok "rollback aplicado (verifica el md5 de producción de ambas políticas)"; else falla "rollback"; grep ERROR "$TMP/out"; fi
[ "$(huella | md5sum)" = "$H0" ] && ok "huella tras rollback = estado inicial (funciones, permisos, políticas, esquemas)" || { falla "huella ≠ inicial"; huella | diff "$TMP/h0" - | head; }
q -At -f huella.sql >"$TMP/hp"; mal=0; while read -r l; do grep -qxF "$l" "$TMP/hp" || mal=$((mal+1)); done < huellas-produccion.txt
[ "$mal" -eq 0 ] && ok "funciones y políticas otra vez idénticas a producción (md5)" || falla "$mal diferencias con producción tras rollback"
foto >"$TMP/f2"; diff -q "$TMP/f0" "$TMP/f2" >/dev/null && ok "foto tras rollback = foto inicial" || { falla "foto tras rollback distinta"; diff "$TMP/f0" "$TMP/f2" | head; }
q -f $MIG >/dev/null 2>&1; q -f $DOWN >/dev/null 2>&1
debe_abortar $DOWN "calif_rls no existe: la migración no está aplicada o ya se revirtió"
if q -f $MIG >/dev/null 2>&1 && [ "$(huella | md5sum)" = "$H1" ]; then ok "reaplicación deja la misma huella"; else falla "reaplicación"; fi

if [ "${MEDIR:-1}" != "0" ]; then
  paso "Escala de producción: permisos y rendimiento (antes / después)"
  DB=calif_escala ./construir.sh >/dev/null || { falla "réplica a escala"; exit 1; }
  DB=calif_escala
  for f in 00-utilidades.sql 03-foto.sql 04-escala.sql 05-medir.sql; do q -f $f >/dev/null || { falla "carga $f"; exit 1; }; done
  q -At -c "select count(*)||' notas, '||(select count(*) from public.schedule_slots)||' bloques, '||(select count(*) from public.cursos)||' cursos, '||(select count(*) from public.docentes)||' fichas' from public.calificaciones" | sed 's/^/       /'
  fe() { q -At -c "select cuenta||' '||pc.foto_escala(id) from pc.cuentas_escala order by cuenta"; }
  med() { q -At -c "select c.cuenta||'|'||m.filas||'|'||m.mediana_ms from pc.cuentas_escala c, lateral pc.medir(c.id, pc.consulta('$1'), $2) m order by c.cuenta"; }
  mkdir -p resultados
  plan() { q -At -c "begin" -c "select set_config('request.jwt.claims', json_build_object('sub', $1, 'role','authenticated')::text, true)" \
              -c "set local role authenticated" -c "explain (analyze, buffers, costs off) $(q -At -c "select pc.consulta('lista')")" -c "rollback" \
              | grep -v -E '^(BEGIN|ROLLBACK|SET|\{.*\})$'; }
  concurrente() { # 8 sesiones simultáneas, cada una con un docente distinto; mediana por sesión
    local i
    for i in 1 2 3 4 5 6 7 8; do
      q -At -c "select 'sesión $i docente $i|'||m.filas||'|'||m.mediana_ms from pc.medir(pc.e('doc', $i), pc.consulta('lista'), $1) m" >"$TMP/conc$i" &
    done; wait; cat "$TMP"/conc?
  }
  fe >"$TMP/e0"
  med lista 3 >"$TMP/m0l"; med pantalla 3 >"$TMP/m0p"
  plan "pc.e('doc', 18)" >resultados/plan-antes-docente-sin-notas.txt
  plan "pc.e('admin', 1)" >resultados/plan-antes-admin.txt
  concurrente 3 >"$TMP/c0"
  q -f $MIG >/dev/null || falla "migración a escala"
  fe >"$TMP/e1"
  diff -q "$TMP/e0" "$TMP/e1" >/dev/null && ok "a escala: mismas filas visibles, actualizables, borrables y mismos 637 destinos de INSERT por cuenta ($(wc -l <"$TMP/e1") cuentas)" \
    || { falla "a escala cambió el acceso"; diff "$TMP/e0" "$TMP/e1" | head; }
  med lista 9 >"$TMP/m1l"; med pantalla 9 >"$TMP/m1p"
  plan "pc.e('doc', 18)" >resultados/plan-despues-docente-sin-notas.txt
  plan "pc.e('admin', 1)" >resultados/plan-despues-admin.txt
  concurrente 9 >"$TMP/c1"
  {
    echo "Medición local reproducible ($(date -u +%F), PostgreSQL $(q -At -c 'show server_version'), $(nproc) núcleos)."
    echo "Mediana en ms de la consulta completa como la cuenta (RLS incluido). Antes: 3 repeticiones; después: 9."
    echo
    echo "LISTA (todas las notas visibles)            | filas | antes ms | después ms"
    join -t'|' "$TMP/m0l" "$TMP/m1l" | awk -F'|' '{printf "%-44s | %5s | %8s | %10s\n", $1, $2, $3, $5}'
    echo
    echo "PANTALLA (un curso + una asignatura)         | filas | antes ms | después ms"
    join -t'|' "$TMP/m0p" "$TMP/m1p" | awk -F'|' '{printf "%-44s | %5s | %8s | %10s\n", $1, $2, $3, $5}'
    echo
    echo "CONCURRENTE (8 sesiones a la vez, LISTA)     | filas | antes ms | después ms"
    join -t'|' "$TMP/c0" "$TMP/c1" | awk -F'|' '{printf "%-44s | %5s | %8s | %10s\n", $1, $2, $3, $5}'
  } >resultados/medicion.txt
  cat resultados/medicion.txt | sed 's/^/       /'
  max_doc=$(awk -F'|' '$1 ~ /docente/ {if ($3+0 > m) m = $3+0} END {print m+0}' "$TMP/m1l")
  max_conc=$(awk -F'|' '{if ($3+0 > m) m = $3+0} END {print m+0}' "$TMP/c1")
  awk "BEGIN {exit !($max_doc < 200)}" && ok "después: ningún docente supera 200 ms en LISTA (máximo $max_doc ms)" || falla "docente sobre 200 ms ($max_doc ms)"
  awk "BEGIN {exit !($max_conc < 200)}" && ok "después: con 8 sesiones simultáneas ninguna supera 200 ms (máximo $max_conc ms)" || falla "concurrente sobre 200 ms ($max_conc ms)"
fi

echo
if [ "$fallos" -eq 0 ]; then echo "RESULTADO: OK ($oks comprobaciones)"; else echo "RESULTADO: $fallos FALLOS ($oks OK)"; exit 1; fi
