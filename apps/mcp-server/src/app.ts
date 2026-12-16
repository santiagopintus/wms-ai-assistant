import { randomUUID, timingSafeEqual } from "node:crypto";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Queryable } from "./lib/db.js";
import { errorFields, logger as rootLogger, type Logger } from "./lib/log.js";
import { createServer } from "./server.js";

export interface HttpAppOptions {
  db: Queryable;
  /** Bearer token every /mcp request must carry. */
  token: string;
  /** Browser origins allowed to call /mcp; server-to-server calls send none. */
  allowedOrigins?: string[];
  log?: Logger;
}

// The backend forwards its request id so both services' logs share it.
const REQUEST_ID = /^[\w.:-]{1,128}$/;

/** Express app for the Streamable HTTP transport (stateless). Exported for tests. */
export function createHttpApp({
  db,
  token,
  allowedOrigins = [],
  log = rootLogger,
}: HttpAppOptions) {
  if (!token) throw new Error("createHttpApp: token is required");
  const expected = Buffer.from(token);

  function tokenMatches(header: string | undefined): boolean {
    const given = Buffer.from(header?.replace(/^Bearer\s+/i, "") ?? "");
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  const app = express();
  app.disable("x-powered-by");

  // Liveness, then readiness (can reach the database). Unauthenticated, no details.
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.get("/health/ready", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({ ok: true, db: true });
    } catch (error) {
      log.error("readiness check failed", errorFields(error));
      res.status(503).json({ ok: false, db: false });
    }
  });

  app.use(express.json({ limit: "100kb" }));

  app.use("/mcp", (req, res, next) => {
    // DNS-rebinding protection: browsers send Origin; server-to-server does not.
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      res.status(403).json({ error: "Origin not allowed" });
      return;
    }
    if (!tokenMatches(req.headers.authorization)) {
      log.warn("unauthorized mcp request", { ip: req.ip });
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  });

  // Stateless mode: a fresh server + transport per request, no session store.
  app.post("/mcp", async (req, res) => {
    const incoming = req.get("x-request-id");
    const requestId =
      incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader("X-Request-Id", requestId);
    const reqLog = log.child({ requestId });
    const server = createServer(db, { log: reqLog });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      reqLog.error("mcp request failed", errorFields(error));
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

  return app;
}
