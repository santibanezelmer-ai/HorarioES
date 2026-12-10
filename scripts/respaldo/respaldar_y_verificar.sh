#!/usr/bin/env bash
# scripts/respaldo/respaldar_y_verificar.sh — respaldo lógico externo de Supabase y prueba de que
# se puede restaurar. Se ejecuta en un equipo con Docker, la CLI de Supabase y psql 17.
#
#   export DB_URL='postgresql://postgres.<ref>:<contraseña>@<host del pooler>:5432/postgres'
#   bash scripts/respaldo/respaldar_y_verificar.sh /ruta/segura/respaldo-$(date +%Y%m%d)
#
# 1. Toma la huella de producción (solo lectura).
# 2. Exporta roles, estructura y datos con `supabase db dump` (procedimiento oficial).
# 3. Levanta un Supabase local vacío (Postgres 17), restaura ahí los tres archivos y toma la huella.
# 4. Compara: si son idénticas, el respaldo está probado. Si no, NO se continúa con la publicación.
# El proyecto Free no tiene respaldos automáticos: este respaldo es el que permite recuperar.
# Los archivos tienen datos personales: guardarlos fuera del repositorio y con acceso restringido.
set -euo pipefail
: "${DB_URL:?Defina DB_URL con la cadena de conexión (no la escriba en archivos)}"
DEST="${1:?Indique la carpeta de destino}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$DEST" && chmod 700 "$DEST"
cd "$DEST"

echo "== 1. Huella de producción"
psql "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -f "$AQUI/huella.sql" > huella_produccion.txt
wc -l < huella_produccion.txt

echo "== 2. Respaldo"
supabase db dump --db-url "$DB_URL" -f roles.sql --role-only
supabase db dump --db-url "$DB_URL" -f schema.sql
supabase db dump --db-url "$DB_URL" -f data.sql --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"
sha256sum roles.sql schema.sql data.sql > SHA256SUMS
echo "== 2b. Huella después del respaldo (si cambió, hubo escrituras durante el respaldo)"
psql "$DB_URL" -X -A -t -q -v ON_ERROR_STOP=1 -f "$AQUI/huella.sql" > huella_produccion_2.txt
diff -q huella_produccion.txt huella_produccion_2.txt || echo "AVISO: la base cambió mientras se respaldaba; comparar con huella_produccion_2.txt"

echo "== 3. Restauración de prueba en Supabase local"
mkdir -p prueba && cd prueba
[ -f supabase/config.toml ] || supabase init --force >/dev/null
sed -i.bak 's/^major_version = .*/major_version = 17/' supabase/config.toml
supabase start -x studio,imgproxy,inbucket,edge-runtime,logflare,vector,realtime,storage-api >/dev/null
LOCAL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
psql "$LOCAL" --single-transaction -v ON_ERROR_STOP=1 -q \
  -f ../roles.sql -f ../schema.sql -c 'SET session_replication_role = replica' -f ../data.sql
psql "$LOCAL" -X -A -t -q -v ON_ERROR_STOP=1 -f "$AQUI/huella.sql" > ../huella_restaurada.txt
supabase stop --no-backup >/dev/null
cd ..

echo "== 4. Comparación"
if diff huella_produccion_2.txt huella_restaurada.txt; then
  echo "RESPALDO VERIFICADO: la copia restaurada es idéntica ($(wc -l < huella_restaurada.txt) tablas y objetos)"
else
  echo "EL RESPALDO NO COINCIDE: no continuar con la publicación" >&2
  exit 1
fi
