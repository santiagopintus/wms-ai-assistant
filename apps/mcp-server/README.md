# WMS MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server exposing the
warehouse database as typed, read-only tools, plus a resource and a prompt.

| Kind     | Name                                   | Purpose                                                                                           |
| -------- | -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| tool     | `get_stock`                            | Stock for one SKU                                                                                 |
| tool     | `get_all_stock`                        | Full inventory                                                                                    |
| tool     | `get_top_selling_products`             | Best sellers over N days                                                                          |
| tool     | `get_low_stock_items`                  | Items at/below reorder threshold                                                                  |
| tool     | `get_stock_history`                    | Daily sales + _estimated_ stock level (no stock ledger exists, so it is reconstructed from sales) |
| resource | `wms://catalog`, `wms://product/{sku}` | Categories/locations; one product                                                                 |
| prompt   | `weekly_restock_review`                | Guided restock analysis                                                                           |

Every tool has an `outputSchema` and returns `structuredContent` (for rich UIs)
plus a short text summary (for the model), and is annotated `readOnlyHint`.

## Run

```bash
cp apps/mcp-server/.env.example apps/mcp-server/.env   # fill in DB + MCP_AUTH_TOKEN
npm run dev:mcp                                         # Streamable HTTP on :4100/mcp
npm run inspect -w mcp-server                           # MCP Inspector over stdio
npm test -w mcp-server
```

### Tests

- `src/app.test.ts` — HTTP surface: bearer auth, `Origin` check, health probes, request ids.
- `src/server.test.ts` — every tool, input validation and database failures, over an in-memory transport with a fake DB.
- `src/integration.test.ts` — every tool against a real, seeded Postgres while connected as the read-only role
  (also checks the role cannot write). Skipped unless `WMS_IT_DATABASE_URL` is set; CI runs it against a
  `postgres:16` service:

  ```bash
  PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres RO_PASSWORD=wms_ro_test scripts/setup-it-db.sh
  WMS_IT_DATABASE_URL=postgres://wms_mcp_ro:wms_ro_test@localhost:5432/postgres npm test -w mcp-server
  ```

- `apps/backend/src/chat/mcp-e2e.test.ts` — the backend's MCP client against this server's HTTP app.

## Use from Claude Desktop (stdio)

```json
{
  "mcpServers": {
    "wms": {
      "command": "npx",
      "args": ["tsx", "/abs/path/to/apps/mcp-server/src/stdio.ts"],
      "env": {
        "SUPABASE_DB_HOST": "...",
        "SUPABASE_DB_USER": "...",
        "SUPABASE_DB_PASS": "..."
      }
    }
  }
}
```

## Security

- DB role is read-only (`supabase/readonly-role.sql`), 5 s statement timeout, `LIMIT`s on list queries.
- HTTP requires `Authorization: Bearer $MCP_AUTH_TOKEN` (constant-time compare) and rejects unknown browser `Origin`s.
- Inputs are validated by zod before any query runs; all SQL is parameterized.
- A failed query returns a generic tool error (`isError`); the real error (host, SQL, role) is only logged server-side.
- `GET /health` (liveness) and `GET /health/ready` (runs `SELECT 1`) need no token and reveal no details.
- Structured JSON logs on stderr, one line per tool call (`tool`, `durationMs`, `requestId` forwarded by the backend).

Token and password rotation, logging and monitoring: [`docs/SECURITY.md`](../../docs/SECURITY.md).
