import request from "supertest";
import { createHttpApp } from "./app.js";
import type { Queryable } from "./lib/db.js";
import { memoryLogger } from "./lib/log.js";

// HTTP surface of the MCP server: auth, origin check, health probes and
// request-id propagation. The MCP protocol itself is covered in server.test.ts.

const TOKEN = "test-token-0123456789";

const okDb: Queryable = { query: async () => ({ rows: [] }) as never };
const downDb: Queryable = {
  query: async () => {
    throw new Error("connect ECONNREFUSED db.internal:6543");
  },
};

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "0" },
  },
};

const mcpPost = (app: ReturnType<typeof createHttpApp>) =>
  request(app)
    .post("/mcp")
    .set("Accept", "application/json, text/event-stream");

describe("MCP HTTP app", () => {
  it("rejects requests without the bearer token and logs it without the token", async () => {
    const { log, entries } = memoryLogger();
    const app = createHttpApp({ db: okDb, token: TOKEN, log });
    await mcpPost(app).send(initialize).expect(401);
    await mcpPost(app)
      .set("Authorization", "Bearer wrong-token-000000000")
      .send(initialize)
      .expect(401);
    expect(entries.map((e) => e.msg)).toEqual([
      "unauthorized mcp request",
      "unauthorized mcp request",
    ]);
    expect(JSON.stringify(entries)).not.toContain("wrong-token");
  });

  it("rejects browser origins that are not allowlisted, even with a valid token", async () => {
    const app = createHttpApp({
      db: okDb,
      token: TOKEN,
      log: memoryLogger().log,
    });
    await mcpPost(app)
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("Origin", "https://evil.example")
      .send(initialize)
      .expect(403);
  });

  it("echoes a well-formed X-Request-Id and replaces a malformed one", async () => {
    const app = createHttpApp({
      db: okDb,
      token: TOKEN,
      log: memoryLogger().log,
    });
    const ok = await mcpPost(app)
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("X-Request-Id", "req-123")
      .send(initialize)
      .expect(200);
    expect(ok.headers["x-request-id"]).toBe("req-123");

    const bad = await mcpPost(app)
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("X-Request-Id", "bad id <script>")
      .send(initialize)
      .expect(200);
    expect(bad.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("serves liveness and readiness without auth", async () => {
    const app = createHttpApp({
      db: okDb,
      token: TOKEN,
      log: memoryLogger().log,
    });
    await request(app).get("/health").expect(200, { ok: true });
    await request(app).get("/health/ready").expect(200, { ok: true, db: true });
  });

  it("reports not ready when the database is down, without leaking details", async () => {
    const { log, entries } = memoryLogger();
    const app = createHttpApp({ db: downDb, token: TOKEN, log });
    const res = await request(app).get("/health/ready").expect(503);
    expect(res.body).toEqual({ ok: false, db: false });
    expect(JSON.stringify(entries)).toContain("ECONNREFUSED");
  });
});
