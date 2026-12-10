#!/usr/bin/env bash
# Pruebas SQL de C2 (anotaciones del docente + reemplazos) en una réplica LOCAL de PostgreSQL.
# NUNCA apuntar a Supabase: crea y borra la base de datos local "c2_prueba".
#
# Uso:  PGHOST=/ruta/socket PGPORT=54998 PGUSER=postgres pruebas/sql/c2/correr.sh
#       (PSQL=/usr/lib/postgresql/16/bin/psql si psql no está en el PATH)
#
# Secuencia: réplica (00-03) → 01 + 04 (estado actual de producción) → matrices sin 06 →
# 06 → guardas (05, 02 y 06 repetida abortan) → matrices con 06 → 07 con política alterada y con
# política ajena (aborta sin cambios) → 07 → huella = antes de 06 → matrices sin 06 otra vez →
# 05 → 02 → huella = estado inicial. Sale con código 1 ante cualquier FALLO o error inesperado.
set -uo pipefail
cd "$(dirname "$0")"
MIG=../../../docs/seguridad/c1-rls
PSQL=${PSQL:-psql}
DB=c2_prueba
case "${PGHOST:-}" in *supabase*|*pooler*) echo "ABORTADO: PGHOST parece Supabase"; exit 2 ;; esac
fallos=0; oks=0

q() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
huella() { q -At -f huella.sql; }
paso() { echo; echo "══ $*"; }
ok() { oks=$((oks + 1)); echo "OK     $*"; }
falla() { fallos=$((fallos + 1)); echo "FALLO  $*"; }

aplicar() { # aplicar <archivo> <texto esperado en el aviso final>
  local out; out=$(q -f "$1" 2>&1)
  if [ $? -eq 0 ] && grep -q "$2" <<<"$out"; then ok "$(basename "$1") → «$2»"; else falla "$(basename "$1")"; echo "$out" | tail -5; fi
}
debe_abortar() { # debe_abortar <archivo> <texto del error>
  local antes out; antes=$(huella); out=$(q -f "$1" 2>&1)
  if [ $? -ne 0 ] && grep -q "$2" <<<"$out" && [ "$(huella)" = "$antes" ]; then ok "$(basename "$1") aborta sin cambios: «$2»"
  else falla "$(basename "$1") debía abortar con «$2»"; echo "$out" | tail -3; fi
}
matriz() { # matriz <archivo>: cada fila debe terminar en OK
  local out n_ok n_falla n_total
  out=$(q -At -f "$1" 2>&1 | grep -v -E '^(BEGIN|ROLLBACK)$')
  n_total=$(grep -c "^begin;" "$1"); n_ok=$(grep -c -E "(^| )OK  " <<<"$out")
  n_falla=$(grep -c -E "FALLO|ERROR" <<<"$out")
  if [ "$n_falla" -eq 0 ] && [ "$n_ok" -eq "$n_total" ]; then ok "$1: $n_ok/$n_total filas"
  else falla "$1: $n_ok/$n_total OK"; grep -E -A1 "FALLO|ERROR" <<<"$out"; fi
}

paso "Réplica"
"$PSQL" -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" || exit 2
"$PSQL" -X -q -d postgres -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end \$\$" || exit 2
for f in 00-replica.sql 01-datos-c2.sql 02-datos-reemplazos.sql 03-funciones-prueba.sql; do
  q -f "$f" >/dev/null 2>&1 && ok "$f" || { falla "$f"; q -f "$f" 2>&1 | grep ERROR | head -3; exit 1; }
done
H0=$(huella); echo "huella inicial: $H0"

paso "Estado actual de producción (01 + 04)"
aplicar $MIG/01-migracion-correctiva.sql "C1-RLS: correcto"
aplicar $MIG/04-correccion-has-any-role.sql "C1-RLS 04: correcto"
H1=$(huella); echo "huella sin 06: $H1"
matriz matriz-c2-sin06.sql; matriz matriz-reemplazos-sin06.sql; matriz consultas-app-sin06.sql

paso "06"
aplicar $MIG/06-docente-anotaciones.sql "C2 06: correcto"
debe_abortar $MIG/05-rollback-has-any-role.sql "la migración 06 (c2_rls) está aplicada"
debe_abortar $MIG/02-rollback.sql "la migración 06 (c2_rls) está aplicada"
debe_abortar $MIG/06-docente-anotaciones.sql "ya existe el esquema c2_rls"
matriz matriz-c2-con06.sql; matriz matriz-reemplazos-con06.sql; matriz consultas-app-con06.sql

paso "07: integridad"
q -c "alter policy c2_reemplazo_cursos on public.cursos using (true)"
debe_abortar $MIG/07-rollback-docente-anotaciones.sql "no coinciden con las que creó 06"
q -c "alter policy c2_reemplazo_cursos on public.cursos using (id = any ((select c2_rls.c2_cursos_reemplazo())::uuid[]))"
q -c "create policy zz_ajena on public.cursos for select to authenticated using (id = any ((select c2_rls.c2_cursos_reemplazo())::uuid[]))"
debe_abortar $MIG/07-rollback-docente-anotaciones.sql "usa c2_rls y 06 no la creó"
q -c "drop policy zz_ajena on public.cursos"

paso "07 y cadena de reversión"
aplicar $MIG/07-rollback-docente-anotaciones.sql "C2 07: correcto"
[ "$(huella)" = "$H1" ] && ok "huella tras 07 = sin 06" || falla "huella tras 07 ($(huella)) ≠ $H1"
matriz matriz-c2-sin06.sql; matriz matriz-reemplazos-sin06.sql; matriz consultas-app-sin06.sql
q -f $MIG/05-rollback-has-any-role.sql >/dev/null 2>&1 && ok "05" || falla "05"
q -f $MIG/02-rollback.sql >/dev/null 2>&1 && ok "02" || falla "02"
[ "$(huella)" = "$H0" ] && ok "huella tras 07 → 05 → 02 = inicial" || falla "huella final ($(huella)) ≠ $H0"

echo
if [ "$fallos" -eq 0 ]; then echo "RESULTADO: OK ($oks comprobaciones)"; else echo "RESULTADO: $fallos FALLOS ($oks OK)"; exit 1; fi
