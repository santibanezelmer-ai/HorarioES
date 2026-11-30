#!/usr/bin/env bash
# Ejecuta la prueba de integración de R2. Requiere: preparar.sh, node_modules del repositorio y
# el paquete «pg» (no forma parte de las dependencias del proyecto), por ejemplo:
#   npm install --prefix /tmp/pgdeps pg@8.23.1  →  PG_MODULE_DIR=/tmp/pgdeps/node_modules
# Uso (como root): PG_MODULE_DIR=... bash supabase/tests/integracion/ejecutar.sh "$PWD"
set -euo pipefail
REPO=$1; AQUI=$(cd "$(dirname "$0")" && pwd)
: "${PG_MODULE_DIR:?Indica PG_MODULE_DIR (carpeta node_modules que contiene pg)}"
OUT=$(mktemp -d)
node "$AQUI/construir.mjs" "$REPO" "$AQUI/integracion-r2.test.ts" "$OUT/r2.cjs"
NODE_PATH="$PG_MODULE_DIR" PG_MODULE_DIR="$PG_MODULE_DIR" node "$OUT/r2.cjs"
