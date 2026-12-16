import { Router, type RequestHandler } from "express";
import request from "supertest";
import { appConfigFromEnv, createApp, type AppConfig } from "./app.js";
import { MAX_MESSAGES, validateChatBody } from "./chat/stream.js";

// HTTP hardening of the backend: CORS, body size, rate limits, health probes
// and request ids. The chat turn itself is covered in chat/*.test.ts.

const config = (over: Partial<AppConfig> = {}): AppConfig => ({
  corsOrigins: ["https://wms.example.com"],
  trustProxy: 0,
  chatPerMinute: 2,
  chatPerDay: 100,
  apiPerMinute: 100,
  bodyLimit: "1kb",
  mcpServerUrl: "http://mcp.invalid/mcp",
  ...over,
});

const okChat: RequestHandler = (req, res) => {
  res.json({ ok: true, requestId: req.id });
};
const data = Router().get("/products", (_req, res) => {
  res.json([]);
});

const app = (over: Partial<AppConfig> = {}, ready = async () => true) =>
  createApp(config(over), { chat: okChat, data, ready });

const msg = {
  messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }],
};

describe("backend app", () => {
  it("only allows the configured browser origin", async () => {
    const a = app();
    const allowed = await request(a)
      .get("/api/products")
      .set("Origin", "https://wms.example.com");
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "https://wms.example.com",
    );
    const other = await request(a)
      .get("/api/products")
      .set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rate-limits chat turns per client with a JSON message", async () => {
    const a = app({ chatPerMinute: 2 });
    await request(a).post("/api/chat").send(msg).expect(200);
    await request(a).post("/api/chat").send(msg).expect(200);
    const res = await request(a).post("/api/chat").send(msg).expect(429);
    expect(res.body.error).toBe("rate_limited");
    expect(res.headers["retry-after"]).toBeDefined();
    // Other routes have their own budget.
    await request(a).get("/api/products").expect(200);
  });

  it("enforces the daily chat cap", async () => {
    const a = app({ chatPerMinute: 100, chatPerDay: 1 });
    await request(a).post("/api/chat").send(msg).expect(200);
    const res = await request(a).post("/api/chat").send(msg).expect(429);
    expect(res.body.message).toMatch(/daily/i);
  });

  it("rejects oversized and malformed bodies with JSON errors", async () => {
    const a = app({ bodyLimit: "1kb" });
    const big = {
      messages: [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "x".repeat(2000) }],
        },
      ],
    };
    const tooBig = await request(a).post("/api/chat").send(big).expect(413);
    expect(tooBig.body.error).toBe("payload_too_large");
    const bad = await request(a)
      .post("/api/chat")
      .set("Content-Type", "application/json")
      .send("{nope")
      .expect(400);
    expect(bad.body.error).toBe("invalid_request");
  });

  it("gives every request an id, honoring a well-formed upstream one", async () => {
    const a = app({ chatPerMinute: 100 });
    const own = await request(a).post("/api/chat").send(msg).expect(200);
    expect(own.headers["x-request-id"]).toBe(own.body.requestId);
    const upstream = await request(a)
      .post("/api/chat")
      .set("X-Request-Id", "lb-42")
      .send(msg)
      .expect(200);
    expect(upstream.body.requestId).toBe("lb-42");
    const bogus = await request(a)
      .post("/api/chat")
      .set("X-Request-Id", "a b c")
      .send(msg)
      .expect(200);
    expect(bogus.body.requestId).not.toBe("a b c");
  });

  it("serves liveness always and readiness from the dependency check", async () => {
    await request(app()).get("/health").expect(200, { ok: true });
    await request(app({}, async () => true))
      .get("/health/ready")
      .expect(200, { ok: true, mcp: true });
    await request(app({}, async () => false))
      .get("/health/ready")
      .expect(503, { ok: false, mcp: false });
  });
});

describe("validateChatBody", () => {
  it.each([
    [undefined, /non-empty/],
    [{}, /non-empty/],
    [{ messages: [] }, /non-empty/],
    [{ messages: "hi" }, /non-empty/],
    [{ messages: [{ role: "user" }] }, /parts/],
    [
      {
        messages: Array.from(
          { length: MAX_MESSAGES + 1 },
          () => msg.messages[0],
        ),
      },
      /too many/,
    ],
  ])("rejects %j", (body, error) => {
    const out = validateChatBody(body);
    expect("error" in out && out.error).toMatch(error);
  });

  it("accepts a normal conversation", () => {
    expect(validateChatBody(msg)).toEqual(msg);
  });
});

describe("appConfigFromEnv", () => {
  it("requires CORS_ORIGIN in production", () => {
    expect(() => appConfigFromEnv({ NODE_ENV: "production" })).toThrow(
      /CORS_ORIGIN/,
    );
  });

  it("parses a comma-separated origin list and numeric limits", () => {
    const c = appConfigFromEnv({
      CORS_ORIGIN: "https://a.example, https://b.example",
      TRUST_PROXY: "1",
      CHAT_RATE_LIMIT_PER_MINUTE: "5",
    });
    expect(c.corsOrigins).toEqual(["https://a.example", "https://b.example"]);
    expect(c.trustProxy).toBe(1);
    expect(c.chatPerMinute).toBe(5);
    expect(c.chatPerDay).toBe(200);
  });

  it("defaults to localhost outside production", () => {
    expect(appConfigFromEnv({}).corsOrigins).toEqual(["http://localhost:3000"]);
  });
});
