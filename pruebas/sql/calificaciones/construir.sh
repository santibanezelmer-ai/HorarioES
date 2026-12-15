#!/usr/bin/env bash
# Arma la réplica local "calif_prueba": réplica de matrícula (misma cadena que pruebas/sql/matricula)
# + dominio de calificaciones de producción (01-base.sql). Solo PostgreSQL LOCAL.
# Uso: construir.sh  (con PGHOST/PGPORT/PGUSER/PSQL como correr.sh). Sale ≠0 si algo falla.
set -uo pipefail
cd "$(dirname "$0")"
RAIZ=../../..; M=../matricula
PSQL=${PSQL:-psql}; DB=${DB:-calif_prueba}
case "${PGHOST:-}${PGHOSTADDR:-}" in
  *supabase*|*pooler*|*amazonaws*|*.com*|*.co*|*.cl*) echo "ABORTADO: el servidor no parece local"; exit 2 ;;
esac
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
q() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
cargar() { q -f "$1" >"$T/out" 2>&1 || { echo "FALLO carga $1"; grep -E "ERROR|LINE" "$T/out" | head -5; exit 1; }; }
"$PSQL" -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" || exit 2
cargar $M/00-base.sql
C1=$RAIZ/docs/seguridad/c1-rls
{ sed -n '236,338p' $C1/01-migracion-correctiva.sql; sed -n '351,379p' $C1/01-migracion-correctiva.sql
  sed -n '113,117p' $C1/04-correccion-has-any-role.sql; } >"$T/01-c1-rls.sql"
cargar "$T/01-c1-rls.sql"
for m in 20261201120050_aprobar_matricula_autorizada 20261211120000_matricula_estado_verificada \
         20261211120100_matricula_oficializacion 20261211120200_matricula_correcciones; do
  cargar $RAIZ/supabase/migrations/$m.sql
done
cargar $M/02-politicas.sql
for m in 20261214174847_matricula_ingreso_docentes 20261215120000_cierre_seguridad_matricula \
         20261215130000_matricula_asignacion_docente 20261215140000_rendimiento_rls_indices; do
  cargar $RAIZ/supabase/migrations/$m.sql
done
cargar 01-base.sql
# Huella: cada función y política listada en huellas-produccion.txt debe ser idéntica en la réplica.
q -At -f huella.sql >"$T/local"
mal=0
while read -r linea; do grep -qxF "$linea" "$T/local" || { echo "distinta de producción: ${linea% *}"; mal=$((mal+1)); }; done < huellas-produccion.txt
[ "$mal" -eq 0 ] || { echo "FALLO réplica distinta de producción ($mal)"; exit 1; }
echo "réplica idéntica a producción: $(wc -l < huellas-produccion.txt) funciones y políticas"
