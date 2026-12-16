import express from "express";
import request from "supertest";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { experimental_createMCPClient as createMCPClient } from "@ai-sdk/mcp";
import { MockLanguageModelV2, simulateReadableStream } from "ai/test";
import { McpUnavailableError } from "../lib/mcp.js";
import { createChatHandler } from "./stream.js";

// Deterministic end-to-end test of the chat route: an in-memory MCP server
// (same tool name/shape as apps/mcp-server) <-> real MCP client <-> streamText
// with a scripted model. No network, database, or Groq key needed.

const PRODUCT = {
  sku: "SKU-1001",
  name: "Hammer",
  quantityOnHand: 4,
  reorderThreshold: 10,
};

async function fakeMcpClient() {
  const server = new McpServer({ name: "fake-wms", version: "0.0.0" });
  server.registerTool(
    "get_stock",
    {
      description: "Look up stock for a SKU",
      inputSchema: { sku: z.string() },
      outputSchema: {
        found: z.boolean(),
        product: z.object({
          sku: z.string(),
          name: z.string(),
          quantityOnHand: z.number(),
          reorderThreshold: z.number(),
        }),
      },
    },
    async () => ({
      content: [
        { type: "text" as const, text: "Hammer (SKU-1001): 4 on hand." },
      ],
      structuredContent: { found: true, product: PRODUCT },
    }),
  );
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  return createMCPClient({ transport: b as never });
}

const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

function scriptedModel() {
  let step = 0;
  return new MockLanguageModelV2({
    doStream: async () => {
      step++;
      const chunks =
        step === 1
          ? [
              { type: "stream-start", warnings: [] },
              {
                type: "tool-call",
                toolCallId: "c1",
                toolName: "get_stock",
                input: JSON.stringify({ sku: "SKU-1001" }),
              },
              { type: "finish", finishReason: "tool-calls", usage },
            ]
          : [
              { type: "stream-start", warnings: [] },
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "Hammer is low." },
              { type: "text-end", id: "t" },
              { type: "finish", finishReason: "stop", usage },
            ];
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
    },
  });
}

const body = {
  messages: [
    {
      id: "1",
      role: "user",
      parts: [{ type: "text", text: "stock for SKU-1001?" }],
    },
  ],
};

function appWith(handler: ReturnType<typeof createChatHandler>) {
  const app = express();
  app.use(express.json());
  app.post("/api/chat", handler);
  return app;
}

describe("POST /api/chat (MCP client)", () => {
  it("calls the MCP tool, streams structuredContent to the UI, and gives the model only the summary", async () => {
    const model = scriptedModel();
    const client = await fakeMcpClient();
    const closeSpy = jest.spyOn(client, "close");
    const res = await request(
      appWith(createChatHandler({ model, connect: async () => client })),
    )
      .post("/api/chat")
      .send(body)
      .expect(200);

    expect(res.text).toContain('"toolName":"get_stock"');
    expect(res.text).toContain('"type":"tool-output-available"');
    expect(res.text).toContain('"structuredContent"'); // full data reaches the UI
    expect(res.text).toContain("Hammer is low.");

    // 2nd model call = prompt containing the tool result: summary text, no JSON payload.
    const prompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(prompt).toContain("Hammer (SKU-1001): 4 on hand.");
    expect(prompt).not.toContain("reorderThreshold");
    await new Promise((r) => setTimeout(r, 20));
    expect(closeSpy).toHaveBeenCalled();
  });

  it("returns 503 mcp_unavailable when the MCP server cannot be reached", async () => {
    const model = scriptedModel();
    const res = await request(
      appWith(
        createChatHandler({
          model,
          connect: async () => {
            throw new McpUnavailableError("down");
          },
        }),
      ),
    )
      .post("/api/chat")
      .send(body)
      .expect(503);
    expect(res.body.error).toBe("mcp_unavailable");
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("reports a model failure as a stream error without leaking details", async () => {
    const model = new MockLanguageModelV2({
      doStream: async () => {
        throw new Error("groq exploded: secret-detail");
      },
    });
    const client = await fakeMcpClient();
    const res = await request(
      appWith(createChatHandler({ model, connect: async () => client })),
    )
      .post("/api/chat")
      .send(body)
      .expect(200);
    expect(res.text).toContain('"type":"error"');
    expect(res.text).toContain("assistant failed to respond");
    expect(res.text).not.toContain("secret-detail");
  });
});
