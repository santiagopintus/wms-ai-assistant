import type { ToolSet } from "ai";
import { experimental_createMCPClient as createMCPClient, type experimental_MCPClient as MCPClient } from "@ai-sdk/mcp";

/** The MCP server could not be reached (down, cold start, bad URL, auth). */
export class McpUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "McpUnavailableError";
  }
}

export interface McpConfig {
  url: string;
  token?: string;
  /** Per-attempt connect timeout (ms). Generous: free-tier hosts cold-start. */
  timeoutMs: number;
  /** Total connection attempts. */
  attempts: number;
}

export function mcpConfigFromEnv(env: NodeJS.ProcessEnv = process.env): McpConfig {
  return {
    url: env.MCP_SERVER_URL ?? "http://localhost:4100/mcp",
    token: env.MCP_AUTH_TOKEN,
    timeoutMs: Number(env.MCP_CONNECT_TIMEOUT_MS) || 15_000,
    attempts: Number(env.MCP_CONNECT_ATTEMPTS) || 2,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new Error(`timed out after ${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Connect to the WMS MCP server over Streamable HTTP, retrying once on
 * failure. Throws McpUnavailableError so callers can tell "MCP is down" apart
 * from model or tool errors.
 */
export async function connectMcp(config: McpConfig = mcpConfigFromEnv()): Promise<MCPClient> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= config.attempts; attempt++) {
    // Close a client that finishes connecting after we have already timed out.
    let late = false;
    const connecting = createMCPClient({
      name: "wms-backend",
      transport: {
        type: "http",
        url: config.url,
        headers: config.token ? { Authorization: `Bearer ${config.token}` } : undefined,
        redirect: "error",
      },
    });
    connecting.then(
      (c) => late && void c.close().catch(() => {}),
      () => {},
    );
    try {
      return await withTimeout(connecting, config.timeoutMs, () => (late = true));
    } catch (error) {
      lastError = error;
    }
  }
  throw new McpUnavailableError(`Could not connect to MCP server at ${config.url}`, { cause: lastError });
}

/**
 * Fetch the MCP tools for use with streamText. The model only sees the short
 * text summary each tool returns; the full `structuredContent` stays in the
 * tool result that is streamed to the UI, so large tables don't cost tokens.
 */
export async function getMcpTools(client: MCPClient): Promise<ToolSet> {
  // @ai-sdk/mcp pins its own provider-utils copy, so its Tool type is nominally
  // different from the one `ai` expects; the runtime shape is identical.
  const tools = (await client.tools()) as unknown as ToolSet;
  for (const t of Object.values(tools)) {
    t.toModelOutput = (output: unknown) => {
      const r = output as { isError?: boolean; content?: { type: string; text?: string }[] };
      const text =
        (r.content ?? [])
          .filter((c) => c.type === "text" && c.text)
          .map((c) => c.text)
          .join("\n") || "(no output)";
      return r.isError ? { type: "error-text", value: text } : { type: "text", value: text };
    };
  }
  return tools;
}
