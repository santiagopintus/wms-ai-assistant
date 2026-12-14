#!/usr/bin/env bash
# Prepare a throwaway Postgres for the MCP integration test:
# schema + read-only role + seed data. Used by CI; also works locally.
#
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres \
#   RO_PASSWORD=wms_ro_test scripts/setup-it-db.sh
#
# Then: WMS_IT_DATABASE_URL=postgres://wms_mcp_ro:$RO_PASSWORD@$PGHOST:$PGPORT/$PGDATABASE npm test -w mcp-server
set -euo pipefail

: "${PGHOST:?}" "${PGUSER:?}" "${PGPASSWORD:?}"
export PGPORT="${PGPORT:-5432}" PGDATABASE="${PGDATABASE:-postgres}"
RO_PASSWORD="${RO_PASSWORD:-wms_ro_test}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

psql -v ON_ERROR_STOP=1 -q -f "$ROOT/apps/backend/supabase/schema.sql"

# readonly-role.sql is meant for a fresh database; make it re-runnable here.
psql -v ON_ERROR_STOP=1 -q -c "drop owned by wms_mcp_ro" 2>/dev/null || true
psql -v ON_ERROR_STOP=1 -q -c "drop role if exists wms_mcp_ro"
sed "s/'CHANGE_ME'/'${RO_PASSWORD}'/" "$ROOT/apps/mcp-server/supabase/readonly-role.sql" \
  | psql -v ON_ERROR_STOP=1 -q

SUPABASE_DB_HOST="$PGHOST" SUPABASE_DB_PORT="$PGPORT" SUPABASE_DB_NAME="$PGDATABASE" \
SUPABASE_DB_USER="$PGUSER" SUPABASE_DB_PASS="$PGPASSWORD" SUPABASE_DB_SSL=false \
  npm run seed -w backend --silent
