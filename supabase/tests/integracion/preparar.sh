#!/usr/bin/env bash
# Prepara la base LOCAL "r2" en el estado de producción tras M1b: réplica mínima de Supabase,
# datos de prueba, M1a, aprobar_matricula autorizada y M1b reales. Solo socket unix, sin TCP.
# Uso (como root): bash supabase/tests/integracion/preparar.sh "$PWD"   (APLICAR_M1C=1 para añadir M1c)
set -euo pipefail
REPO=$1
B=${PG_BIN:-/usr/lib/postgresql/16/bin}; D=/var/lib/postgresql/m1b_local; W=/var/lib/postgresql/w
bash "$REPO/supabase/tests/semantica/reconstruir.sh" "$REPO"
cp "$REPO/supabase/migrations/20261201120050_aprobar_matricula_autorizada.sql" \
   "$REPO/supabase/migrations/20261201120100_fase1b_privacidad_matriculas.sql" $W/
chown -R postgres $W
su postgres -c "$B/createdb -h $D -T m1b r2 &&
  $B/psql -X -q -h $D -d r2 -v ON_ERROR_STOP=1 -f $W/20261201120050_aprobar_matricula_autorizada.sql &&
  $B/psql -X -q -h $D -d r2 -v ON_ERROR_STOP=1 -f $W/20261201120100_fase1b_privacidad_matriculas.sql" 2>&1 | grep -v NOTICE || true
if [ "${APLICAR_M1C:-0}" = "1" ]; then   # opcional: también M1c (prueba de compatibilidad R2 + M1c)
  cp "$REPO/supabase/migrations/20261201120200_fase1c_cierre_anonimo.sql" $W/ && chown postgres $W/20261201120200_fase1c_cierre_anonimo.sql
  su postgres -c "$B/psql -X -q -h $D -d r2 -v ON_ERROR_STOP=1 -f $W/20261201120200_fase1c_cierre_anonimo.sql" 2>&1 | grep -v NOTICE || true
fi
su postgres -c "$B/psql -X -h $D -d r2 -Atc \"select 'bucket privado: ' || (not public)::text from storage.buckets where id = 'matriculas'\""
