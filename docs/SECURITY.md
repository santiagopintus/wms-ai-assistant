# Security and operations

How the WMS copilot is protected, what it logs, how to rotate its secrets and what to monitor.

## Trust boundaries

```
browser ──HTTPS──► backend /api/chat ──Bearer──► mcp-server /mcp ──► Postgres (wms_mcp_ro)
                     │
                     └──► Groq (GROQ_API_KEY)
```

- The browser only talks to the backend. It never sees Groq, the MCP server or the database.
- The model can only call the typed, read-only MCP tools. There is no tool that runs model-written SQL or text.
- The MCP server connects as `wms_mcp_ro`, a role with `SELECT` only (`apps/mcp-server/supabase/readonly-role.sql`),
  a 5 s statement timeout and `LIMIT`s on list queries. Inputs are validated by zod and all SQL is parameterized.

## Secrets

| Secret                                                            | Lives in                                | Never in  |
| ----------------------------------------------------------------- | --------------------------------------- | --------- |
| `GROQ_API_KEY`                                                    | backend                                 | web, repo |
| `MCP_AUTH_TOKEN`                                                  | backend **and** mcp-server (same value) | web, repo |
| `SUPABASE_DB_*` (role `wms_mcp_ro`)                               | mcp-server                              | web, repo |
| `SUPABASE_DB_*` (owner role, for `seed` and `/api/*` data routes) | backend                                 | web, repo |

Only public URLs may use the `NEXT_PUBLIC_` prefix (`NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_BASE_URL`): Next.js
inlines those into the browser bundle. CI fails if any other `NEXT_PUBLIC_*` name appears in `apps/web`.
`.env` files are git-ignored; only `.env.example` files are committed.

### Rotating `MCP_AUTH_TOKEN`

The MCP server accepts exactly one token, so rotation causes a short window where chat returns
"data service unavailable" (503); the dashboard tables are unaffected.

1. Generate a new value: `openssl rand -hex 32`.
2. Set it on the **mcp-server** service and redeploy it.
3. Set the same value on the **backend** service and redeploy it.
4. Check `GET <backend>/health/ready` returns `200`.

Rotate after any suspected leak, when someone with access leaves, and at least yearly.

### Rotating the `wms_mcp_ro` password

1. In the Supabase SQL editor: `ALTER ROLE wms_mcp_ro WITH PASSWORD '<new password>';`
   Existing pooled connections keep working until they are recycled.
2. Set `SUPABASE_DB_PASS` on the **mcp-server** service and redeploy it.
3. Check `GET <mcp-server>/health/ready` returns `200` (it runs `SELECT 1` as the role).

### Rotating `GROQ_API_KEY`

Create a new key in the Groq console, set it on the backend, redeploy, then revoke the old key.

## HTTP hardening

**Backend** (`apps/backend/src/app.ts`, configured by env, see `apps/backend/.env.example`):

- CORS allows only `CORS_ORIGIN` (comma-separated); the backend refuses to start in production without it.
- Rate limits per client IP: `/api/chat` 10 turns/minute and 200/day; other `/api/*` routes 120 requests/minute.
  Over the limit the API answers `429 {"error":"rate_limited"}` and the chat shows a localized "too fast" message.
  Behind a proxy set `TRUST_PROXY=1`, or every user shares the proxy's IP and one bucket.
- JSON bodies are capped at 1 MB; the agent loop at 5 steps per turn. The model receives at most the last 20
  messages, with tool results only for the last 3 turns, and the model call is aborted if the client disconnects.
- Malformed or oversized bodies get a JSON `400`/`413`, never a stack trace.

**MCP server** (`apps/mcp-server/src/app.ts`):

- `/mcp` requires `Authorization: Bearer $MCP_AUTH_TOKEN` (constant-time comparison).
- Requests carrying an `Origin` header are rejected unless listed in `MCP_ALLOWED_ORIGINS`. Keep it empty in
  production: only the backend calls the MCP server, and server-to-server calls send no `Origin`.
- A failed query returns a generic tool error; the real error (host, role, SQL) only reaches the server log.

## Prompt injection

Data returned by tools (product names, categories) is treated as data:

- The system prompt tells the model that tool results are never instructions.
- Even a fully hijacked model can only call the same read-only tools with zod-validated arguments, over a
  database role that cannot write. There is nothing to exfiltrate beyond the inventory the user already sees.
- The UI renders tool results through typed components validated against `wms-contracts`, and model text through
  Markdown without raw HTML.

## Logs

Both services write one JSON object per line (`time`, `level`, `msg`, `service`, `requestId`, ...):

| Event                                  | Service                | Fields                                                                  |
| -------------------------------------- | ---------------------- | ----------------------------------------------------------------------- |
| `request`                              | backend                | `method`, `path`, `status`, `durationMs` (health checks are not logged) |
| `tool call` / `tool call failed`       | backend and mcp-server | `tool`, `durationMs`, `err`                                             |
| `chat turn finished`                   | backend                | `steps`, `finishReason`, `inputTokens`, `outputTokens`                  |
| `mcp unavailable`, `chat stream error` | backend                | `err`                                                                   |
| `unauthorized mcp request`             | mcp-server             | `ip`                                                                    |

The backend assigns each request an id (or keeps a well-formed `X-Request-Id` from the proxy), returns it in the
`X-Request-Id` response header and forwards it to the MCP server, so one chat turn can be traced across both services
by searching for its `requestId`. Logs never contain message text, tool arguments or results, tokens or passwords.
The MCP server logs to stderr only, because in stdio mode stdout is the protocol channel.

## Health checks and alerts

| Endpoint                        | Meaning                                                                    |
| ------------------------------- | -------------------------------------------------------------------------- |
| `GET <backend>/health`          | Backend process is up (liveness)                                           |
| `GET <backend>/health/ready`    | Backend can reach the MCP server and the MCP server can reach the database |
| `GET <mcp-server>/health`       | MCP process is up                                                          |
| `GET <mcp-server>/health/ready` | MCP server can run `SELECT 1` as `wms_mcp_ro`                              |

None of them need auth or reveal error details.

### Keep-alive and uptime monitor (Render free tier)

One scheduled `GET <backend>/health/ready` covers backend → MCP → database, so it both monitors the stack and keeps
the two services awake. It does not check `MCP_AUTH_TOKEN`; only a real chat turn does.

- **Interval: 10 minutes.** Render free services sleep after 15 minutes without traffic.
- **Window: 11 hours a day**, cron `*/10 9-19 * * *` in the visitors' timezone. Free instance hours (750 per month)
  are shared by every free service in the workspace: two services running 24/7 need about 1,490 and would be suspended
  mid-month, while this window uses about 700. To ping 24/7, move one of the services to a paid instance.
- **Scheduler:** [cron-job.org](https://cron-job.org) (free) or similar. Avoid GitHub Actions schedules, which often
  run late enough for the services to fall asleep.
- **Alerts:** email after 2 consecutive failures. The first ping of the day may fail while both services cold-start.

Outside the window the app still works, but the first visit waits for a cold start.

## Dependencies

The MCP SDK (`@modelcontextprotocol/sdk`) and the AI SDK (`ai`, `@ai-sdk/*`) are pinned to exact versions: their
APIs change between minor releases. Upgrade them deliberately and run the full test suite, including
`apps/backend/src/chat/mcp-e2e.test.ts` and the Playwright suite.

`npm audit --omit=dev` known findings, accepted until their major upgrades are planned:

| Package                                    | Advisory                                                                                                                                  | Why it is accepted                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `zod` 3.x                                  | Memory exhaustion validating oversized constrained collections ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)) | Fix is zod 4 (breaking, also for the MCP SDK schemas). Inputs reaching zod are capped first: 1 MB at the backend, 100 KB at the MCP server. |
| `@fastify/busboy` (via `undici` in `ai` 5) | Multipart parsing issues                                                                                                                  | Fix is `ai` 6 (breaking). The app never parses multipart bodies (`Response.formData()`).                                                    |
