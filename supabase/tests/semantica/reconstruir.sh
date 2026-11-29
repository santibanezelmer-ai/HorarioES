#!/usr/bin/env bash
# Crea desde cero un clúster PostgreSQL 16 LOCAL (solo socket unix, sin TCP) y la base m1b:
# réplica mínima de Supabase + datos de prueba + M1a del repositorio. Nunca toca producción.
set -e
B=${PG_BIN:-/usr/lib/postgresql/16/bin}; D=/var/lib/postgresql/m1b_local; W=/var/lib/postgresql/w; REPO=$1
AQUI=$(cd "$(dirname "$0")" && pwd)
mkdir -p $W; cp "$AQUI"/00_base_supabase_stub.sql "$AQUI"/01_datos_previos.sql "$REPO/supabase/migrations/20261201120000_fase1a_esquema.sql" $W/; chown -R postgres $W
su postgres -c "$B/pg_ctl -D $D stop -m fast >/dev/null 2>&1 || true; rm -rf $D
$B/initdb -D $D -A trust -U postgres >/dev/null
$B/pg_ctl -D $D -o '-c listen_addresses= -k $D' -l $D/log -w start >/dev/null
$B/createdb -h $D m1b
$B/psql -X -q -h $D -d m1b -v ON_ERROR_STOP=1 -f $W/00_base_supabase_stub.sql
$B/psql -X -q -h $D -d m1b -v ON_ERROR_STOP=1 -f $W/01_datos_previos.sql
$B/psql -X -q -h $D -d m1b -v ON_ERROR_STOP=1 -f $W/20261201120000_fase1a_esquema.sql" 2>&1 | grep -v NOTICE || true
