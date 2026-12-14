import type { Request, Response } from "express";
import {
  streamText,
  convertToModelMessages,
  stepCountIs,
  type LanguageModel,
  type UIMessage,
} from "ai";
import { groq } from "../lib/groq.js";
import { connectMcp, getMcpTools, McpUnavailableError } from "../lib/mcp.js";

export const SYSTEM_PROMPT = `You are a warehouse inventory copilot for a single admin user.
You answer by calling the tools exposed by the warehouse MCP server — never
guess or invent numbers:
- get_stock: one product by SKU.
- get_all_stock: the full inventory (sortable by quantity or name).
- get_low_stock_items: products at or below their reorder threshold.
- get_top_selling_products: best sellers over a recent period.
- get_stock_history: daily sales and ESTIMATED stock level for a SKU
  (restocks are not recorded, so always call the levels "estimated").

If a tool reports no match (e.g. an unknown SKU), say so plainly. Keep
answers concise.

The interface renders each tool result automatically as a table, card or
chart right above your reply, so do not repeat full lists or tables of what
the tool returned. Summarize: highlight the key takeaway, the notable rows,
and a suggested next step. Never paste raw JSON, arrays, or objects.

Product categories in this warehouse include "Tools", "Office", "Safety",
"Packaging", and "Electronics" — when the admin's message names one of
these (e.g. "only tools", "just electronics"), they mean the product
category, not anything about how you generate the answer.

When a follow-up asks you to filter, sort, or narrow down a list you
already retrieved (e.g. "only show me the ones in category X", "just the
top 3 of those"), do not fetch the data again — apply the requested
condition against the fields of the data you already have and reply with
only the rows that satisfy it. If nothing matches, say so plainly.`;

export type ChatErrorKind = "mcp_unavailable" | "model_error";

/** Tool-level failures never get here: they are streamed as tool results (isError). */
export function classifyError(error: unknown): { kind: ChatErrorKind; message: string } {
  if (error instanceof McpUnavailableError) {
    return { kind: "mcp_unavailable", message: "The warehouse data service is unavailable. Please try again shortly." };
  }
  return { kind: "model_error", message: "The assistant failed to respond. Please try again." };
}

export interface ChatDeps {
  model: LanguageModel;
  connect: typeof connectMcp;
}

export function createChatHandler(deps: ChatDeps) {
  return async function chatStreamHandler(req: Request, res: Response) {
    const { messages } = req.body as { messages: UIMessage[] };

    let client: Awaited<ReturnType<typeof connectMcp>>;
    let tools: Awaited<ReturnType<typeof getMcpTools>>;
    try {
      client = await deps.connect();
      tools = await getMcpTools(client).catch(async (error) => {
        await client.close().catch(() => {});
        throw new McpUnavailableError("Could not list MCP tools", { cause: error });
      });
    } catch (error) {
      console.error("chatStreamHandler: MCP unavailable:", error);
      const { kind, message } = classifyError(error);
      res.status(503).json({ error: kind, message });
      return;
    }

    const close = () => void client.close().catch(() => {});

    const result = streamText({
      model: deps.model,
      system: SYSTEM_PROMPT,
      messages: convertToModelMessages(messages),
      tools,
      stopWhen: stepCountIs(5),
      onFinish: close,
      onAbort: close,
      onError: ({ error }) => {
        console.error("chatStreamHandler stream error:", error);
        close();
      },
    });

    result.pipeUIMessageStreamToResponse(res, {
      onError: (error) => classifyError(error).message,
    });
  };
}

/** Groq model id; the evals (evals/run.ts) use the same one. */
export const CHAT_MODEL_ID = "openai/gpt-oss-120b";

export const chatStreamHandler = createChatHandler({
  model: groq(CHAT_MODEL_ID),
  connect: () => connectMcp(),
});
