/**
 * Structured JSON logs, one line per event. Always written to stderr: in stdio
 * mode stdout is the MCP protocol channel and any stray line would corrupt it.
 * Never log secrets, auth headers or query parameters' values: only ids, tool
 * names, durations and error summaries.
 */
export type LogFields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

type Level = "info" | "warn" | "error";

export function errorFields(error: unknown): LogFields {
  if (error instanceof Error)
    return { err: { name: error.name, message: error.message } };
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

function defaultWrite(_level: Level, line: string) {
  if (process.env.NODE_ENV === "test") return;
  process.stderr.write(line + "\n");
}

export const logger = createLogger({ service: "mcp-server" });

/** Collects log entries in memory; for tests. */
export function memoryLogger() {
  const entries: ({ level: Level; msg: string } & LogFields)[] = [];
  const log = createLogger({}, (_level, line) =>
    entries.push(JSON.parse(line)),
  );
  return { log, entries };
}
