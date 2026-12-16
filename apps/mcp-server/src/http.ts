import "dotenv/config";
import { createHttpApp } from "./app.js";
import { createPool } from "./lib/db.js";
import { logger } from "./lib/log.js";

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
app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);
app.listen(port, () =>
  logger.info("wms-mcp listening", { port, path: "/mcp" }),
);
