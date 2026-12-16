import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Structured JSON logs, one line per event, so hosting log search can filter
 * by requestId / tool / level. Never log secrets, auth headers or message
 * content: only ids, names, durations and error summaries.
 */
export type LogFields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

type Level = "info" | "warn" | "error";

/** Errors become { name, message } — no stack traces or nested causes in log lines. */
export function errorFields(error: unknown): LogFields {
  if (error instanceof Error) {
    const cause =
      error.cause instanceof Error
        ? `${error.cause.name}: ${error.cause.message}`
        : undefined;
    return {
      err: {
        name: error.name,
        message: error.message,
        ...(cause ? { cause } : {}),
      },
    };
  }
  return { err: { message: String(error) } };
}

export function createLogger(
  base: LogFields = {},
  write: (level: Level, line: string) => void = defaultWrite,
): Logger {
  const emit = (level: Level, msg: string, fields?: LogFields) =>
    write(
      level,
      JSON.stringify({
        time: new Date().toISOString(),
        level,
        msg,
        ...base,
        ...fields,
      }),
    );
  return {
    info: (msg, fields) => emit("info", msg, fields),
    warn: (msg, fields) => emit("warn", msg, fields),
    error: (msg, fields) => emit("error", msg, fields),
    child: (fields) => createLogger({ ...base, ...fields }, write),
  };
}

function defaultWrite(level: Level, line: string) {
  if (process.env.NODE_ENV === "test") return;
  (level === "info" ? console.log : console.error)(line);
}

export const logger = createLogger({ service: "backend" });

// Accept an upstream id (load balancer, client) only if it looks like one.
const REQUEST_ID = /^[\w.:-]{1,128}$/;

declare module "express-serve-static-core" {
  interface Request {
    id: string;
    log: Logger;
  }
}

/** Gives every request an id (echoed as X-Request-Id) and a child logger; logs one line per request. */
export function requestContext(root: Logger = logger) {
  return (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.get("x-request-id");
    req.id = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    req.log = root.child({ requestId: req.id });
    res.setHeader("X-Request-Id", req.id);
    const start = performance.now();
    res.on("finish", () => {
      if (req.path.startsWith("/health")) return; // uptime pings would drown everything else
      req.log.info("request", {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      });
    });
    next();
  };
}
