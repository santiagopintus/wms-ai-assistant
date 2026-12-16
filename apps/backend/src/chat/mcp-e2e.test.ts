import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import request from "supertest";
import { MockLanguageModelV2, simulateReadableStream } from "ai/test";
// Test-only import of the real MCP server (tests are excluded from the build).
import { createHttpApp } from "../../../mcp-server/src/app.js";
import type { Queryable } from "../../../mcp-server/src/lib/db.js";
import { memoryLogger, type Logger } from "../../../mcp-server/src/lib/log.js";
import { connectMcp, getMcpTools, type McpConfig } from "../lib/mcp.js";
import { createChatHandler } from "./stream.js";

// End to end, without network or Groq: the backend's real MCP client talks
// Streamable HTTP + Bearer auth to the real apps/mcp-server app, backed by a
// fake database. Only the language model is scripted.

const TOKEN = "test-token-0123456789";

const LOW_ROW = {
  sku: "SKU-1018",
  name: "Hard Hat",
  category: "Safety",
  quantity_on_hand: 0,
  reorder_threshold: 15,
};

function fakeDb(fail = false): Queryable {
  return {
    async query() {
      if (fail) throw new Error("connection to db.internal:6543 refused");
      return { rows: [LOW_ROW] } as never;
    },
  };
}

let servers: Server[] = [];

async function startMcp(db: Queryable, log?: Logger): Promise<string> {
  const server = createHttpApp({ db, token: TOKEN, log }).listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

afterEach(async () => {
  await Promise.all(
    servers.map((s) => new Promise((resolve) => s.close(resolve))),
  );
  servers = [];
});

const config = (url: string, token = TOKEN): McpConfig => ({
  url,
  token,
  timeoutMs: 3000,
  attempts: 1,
});

const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

/** Calls get_low_stock_items, then answers. */
function scriptedModel() {
  let step = 0;
  return new MockLanguageModelV2({
    doStream: async () => {
      step++;
      const chunks =
        step === 1
          ? [
              { type: "stream-start", warnings: [] },
              // Groq-style explicit null for an omitted optional.
              {
                type: "tool-call",
                toolCallId: "c1",
                toolName: "get_low_stock_items",
                input: '{"thresholdOverride":null}',
              },
              { type: "finish", finishReason: "tool-calls", usage },
            ]
          : [
              { type: "stream-start", warnings: [] },
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: "Restock the hard hats." },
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
      parts: [{ type: "text", text: "what is below threshold?" }],
    },
  ],
};

function chatApp(handler: ReturnType<typeof createChatHandler>) {
  const app = express();
  app.use(express.json());
  app.post("/api/chat", handler);
  return app;
}

/** Parse the SSE UI message stream into chunks. */
function chunks(text: string): Record<string, unknown>[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice("data: ".length)));
}

describe("backend MCP client <-> apps/mcp-server over HTTP", () => {
  it("lists all five read-only tools", async () => {
    const client = await connectMcp(config(await startMcp(fakeDb())));
    try {
      const tools = await getMcpTools(client);
      expect(Object.keys(tools).sort()).toEqual([
        "get_all_stock",
        "get_low_stock_items",
        "get_stock",
        "get_stock_history",
        "get_top_selling_products",
      ]);
    } finally {
      await client.close();
    }
  });

  it("streams validated structuredContent to the UI and only the summary to the model", async () => {
    const url = await startMcp(fakeDb());
    const model = scriptedModel();
    const res = await request(
      chatApp(
        createChatHandler({ model, connect: () => connectMcp(config(url)) }),
      ),
    )
      .post("/api/chat")
      .send(body)
      .expect(200);

    const output = chunks(res.text).find(
      (c) => c.type === "tool-output-available",
    ) as {
      output: { structuredContent: unknown; isError?: boolean };
    };
    expect(output.output.isError).toBeFalsy();
    expect(output.output.structuredContent).toEqual({
      items: [
        {
          sku: "SKU-1018",
          name: "Hard Hat",
          category: "Safety",
          quantityOnHand: 0,
          reorderThreshold: 15,
        },
      ],
    });
    expect(res.text).toContain("Restock the hard hats.");

    const prompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(prompt).toContain("1 products need restocking: SKU-1018 (0/15)");
    expect(prompt).not.toContain("structuredContent");
  });

  it("returns 503 when the bearer token is wrong", async () => {
    const url = await startMcp(fakeDb());
    const model = scriptedModel();
    const res = await request(
      chatApp(
        createChatHandler({
          model,
          connect: () => connectMcp(config(url, "wrong-token-000000000")),
        }),
      ),
    )
      .post("/api/chat")
      .send(body)
      .expect(503);
    expect(res.body.error).toBe("mcp_unavailable");
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("keeps a database failure a tool error: the turn continues and nothing leaks", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const url = await startMcp(fakeDb(true));
    const model = scriptedModel();
    const res = await request(
      chatApp(
        createChatHandler({ model, connect: () => connectMcp(config(url)) }),
      ),
    )
      .post("/api/chat")
      .send(body)
      .expect(200);
    errorSpy.mockRestore();

    const output = chunks(res.text).find(
      (c) => c.type === "tool-output-available",
    ) as {
      output: { isError?: boolean };
    };
    expect(output.output.isError).toBe(true);
    expect(res.text).not.toContain("db.internal");
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(
      "database query did not complete",
    );
    expect(res.text).toContain("Restock the hard hats.");
  });

  it("forwards the backend request id so both services' logs can be joined", async () => {
    const { log, entries } = memoryLogger();
    const url = await startMcp(fakeDb(), log);
    const model = scriptedModel();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = "turn-7";
      next();
    });
    app.post(
      "/api/chat",
      createChatHandler({ model, connect: (o) => connectMcp(config(url), o) }),
    );
    await request(app).post("/api/chat").send(body).expect(200);
    expect(entries).toContainEqual(
      expect.objectContaining({
        msg: "tool call",
        tool: "get_low_stock_items",
        requestId: "turn-7",
      }),
    );
  });
});
