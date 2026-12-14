import "dotenv/config";
import { createHttpApp } from "./app.js";
import { createPool } from "./lib/db.js";

const token = process.env.MCP_AUTH_TOKEN;
if (!token) throw new Error("Missing required env var: MCP_AUTH_TOKEN");

const app = createHttpApp({
  db: createPool(),
  token,
  allowedOrigins: (process.env.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
});

const port = Number(process.env.MCP_PORT) || 4100;
app.listen(port, () => console.log(`wms-mcp listening on http://localhost:${port}/mcp`));
