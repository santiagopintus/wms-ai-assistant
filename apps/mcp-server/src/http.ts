import "dotenv/config";
import { timingSafeEqual } from "node:crypto";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createPool } from "./lib/db.js";
import { createServer } from "./server.js";

const db = createPool();
const token = process.env.MCP_AUTH_TOKEN;
if (!token) throw new Error("Missing required env var: MCP_AUTH_TOKEN");

const allowedOrigins = (process.env.MCP_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function tokenMatches(header: string | undefined): boolean {
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(token!);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const app = express();
app.use(express.json({ limit: "100kb" }));

app.get("/health", (_req, res) => res.json({ ok: true }));

app.use("/mcp", (req, res, next) => {
  // DNS-rebinding protection: browsers send Origin; server-to-server does not.
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    res.status(403).json({ error: "Origin not allowed" });
    return;
  }
  if (!tokenMatches(req.headers.authorization)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
});

// Stateless mode: a fresh server + transport per request, no session store.
app.post("/mcp", async (req, res) => {
  const server = createServer(db);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("mcp request failed:", error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});

const notAllowed = (_req: express.Request, res: express.Response) =>
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed (stateless server)" },
    id: null,
  });
app.get("/mcp", notAllowed);
app.delete("/mcp", notAllowed);

const port = Number(process.env.MCP_PORT) || 4100;
app.listen(port, () => console.log(`wms-mcp listening on http://localhost:${port}/mcp`));
