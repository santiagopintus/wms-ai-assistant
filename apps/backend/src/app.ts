import cors from "cors";
import express, { type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { requestContext } from "./lib/log.js";

export interface AppConfig {
  /** Browser origins allowed by CORS (the web app's domain). */
  corsOrigins: string[];
  /** Proxy hops in front of the app (1 on Render/Railway/Fly), so rate limits see the real client IP. */
  trustProxy: number;
  /** Chat turns allowed per client IP per minute, and per day (each turn costs LLM tokens). */
  chatPerMinute: number;
  chatPerDay: number;
  /** Requests per client IP per minute to the other /api routes. */
  apiPerMinute: number;
  /** Largest accepted JSON body (the chat sends the whole conversation each turn). */
  bodyLimit: string;
  /** MCP server URL; its /health/ready is checked by our /health/ready. */
  mcpServerUrl: string;
}

const intEnv = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && value !== "" && value !== undefined
    ? n
    : fallback;
};

export function appConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const corsOrigins = (env.CORS_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (corsOrigins.length === 0) {
    if (env.NODE_ENV === "production")
      throw new Error("Missing required env var in production: CORS_ORIGIN");
    corsOrigins.push("http://localhost:3000");
  }
  return {
    corsOrigins,
    trustProxy: intEnv(env.TRUST_PROXY, 0),
    chatPerMinute: intEnv(env.CHAT_RATE_LIMIT_PER_MINUTE, 10),
    chatPerDay: intEnv(env.CHAT_RATE_LIMIT_PER_DAY, 200),
    apiPerMinute: intEnv(env.API_RATE_LIMIT_PER_MINUTE, 120),
    bodyLimit: env.CHAT_BODY_LIMIT || "1mb",
    mcpServerUrl: env.MCP_SERVER_URL ?? "http://localhost:4100/mcp",
  };
}

function limiter(limit: number, windowMs: number, message: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "rate_limited", message },
  });
}

export interface AppRoutes {
  chat: RequestHandler;
  data: RequestHandler;
  /** Readiness probe for dependencies; defaults to checking the MCP server. */
  ready?: () => Promise<boolean>;
}

/** Pings the MCP server's readiness probe (which in turn checks its database). */
export function mcpReady(
  mcpServerUrl: string,
  timeoutMs = 5000,
): () => Promise<boolean> {
  const url = new URL("/health/ready", mcpServerUrl);
  return async () => {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error",
      });
      return res.ok;
    } catch {
      return false;
    }
  };
}

export function createApp(config: AppConfig, routes: AppRoutes) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.use(requestContext());
  app.use(
    cors({ origin: config.corsOrigins, exposedHeaders: ["X-Request-Id"] }),
  );

  // Liveness: the process is up. Readiness: it can actually answer a chat turn.
  app.get("/health", (_req, res) => res.json({ ok: true }));
  const ready = routes.ready ?? mcpReady(config.mcpServerUrl);
  app.get("/health/ready", async (_req, res) => {
    const mcp = await ready();
    res.status(mcp ? 200 : 503).json({ ok: mcp, mcp });
  });

  app.use(express.json({ limit: config.bodyLimit }));

  app.post(
    "/api/chat",
    limiter(
      config.chatPerDay,
      24 * 60 * 60_000,
      "Daily message limit reached. Please come back tomorrow.",
    ),
    limiter(
      config.chatPerMinute,
      60_000,
      "Too many messages. Please wait a minute and try again.",
    ),
    routes.chat,
  );
  app.use(
    "/api",
    limiter(
      config.apiPerMinute,
      60_000,
      "Too many requests. Please slow down.",
    ),
    routes.data,
  );

  // Malformed or oversized JSON: a clean 4xx instead of Express's HTML error page.
  app.use(((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status =
      typeof err?.status === "number" && err.status >= 400 && err.status < 500
        ? err.status
        : 500;
    if (status === 500)
      req.log.error("unhandled error", {
        err: { name: err?.name, message: err?.message },
      });
    res.status(status).json({
      error:
        status === 413
          ? "payload_too_large"
          : status === 500
            ? "internal_error"
            : "invalid_request",
    });
  }) as express.ErrorRequestHandler);

  return app;
}
