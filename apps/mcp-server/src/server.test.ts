import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Queryable } from "./lib/db.js";
import { memoryLogger, type Logger } from "./lib/log.js";
import { createServer } from "./server.js";

const PRODUCT = {
  sku: "SKU-1001",
  name: "Hammer",
  category: "Tools",
  price: 12.5,
  reorder_threshold: 10,
  quantity_on_hand: 4,
  warehouse_location: "A-1",
};

// Route by a distinctive fragment of each SQL statement.
function fakeDb(): Queryable & {
  calls: { text: string; params?: unknown[] }[];
} {
  const calls: { text: string; params?: unknown[] }[] = [];
  return {
    calls,
    async query(text: string, params?: unknown[]) {
      calls.push({ text, params });
      if (text.includes("generate_series")) {
        return {
          rows: [
            { day: "2026-01-01", units_sold: "1" },
            { day: "2026-01-02", units_sold: "2" },
            { day: "2026-01-03", units_sold: "3" },
          ],
        } as never;
      }
      if (text.includes("SUM(oi.quantity)"))
        return {
          rows: [
            {
              sku: "SKU-1001",
              name: "Hammer",
              category: "Tools",
              units_sold: "9",
              revenue: "112.5",
            },
          ],
        } as never;
      if (text.includes("GROUP BY category"))
        return { rows: [{ category: "Tools", products: "3" }] } as never;
      if (text.includes("DISTINCT warehouse_location"))
        return { rows: [{ warehouse_location: "A-1" }] } as never;
      if (text.includes("WHERE p.sku = $1"))
        return { rows: params?.[0] === "SKU-1001" ? [PRODUCT] : [] } as never;
      return { rows: [PRODUCT] } as never;
    },
  };
}

async function connect(db = fakeDb(), log?: Logger) {
  const server = createServer(db, { log });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, db };
}

describe("wms mcp server", () => {
  it("lists tools, a resource, and a prompt", async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual([
      "get_all_stock",
      "get_low_stock_items",
      "get_stock",
      "get_stock_history",
      "get_top_selling_products",
    ]);
    expect(
      (await client.listResources()).resources.map((r) => r.uri),
    ).toContain("wms://catalog");
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain(
      "weekly_restock_review",
    );
  });

  it("marks every tool read-only and publishes an output schema", async () => {
    const { client } = await connect();
    for (const tool of (await client.listTools()).tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.outputSchema).toBeDefined();
    }
  });

  it("get_stock returns structured content", async () => {
    const { client } = await connect();
    const res = await client.callTool({
      name: "get_stock",
      arguments: { sku: "SKU-1001" },
    });
    expect(res.structuredContent).toMatchObject({
      found: true,
      product: { sku: "SKU-1001", quantityOnHand: 4, reorderThreshold: 10 },
    });
  });

  it("get_stock reports an unknown SKU without erroring", async () => {
    const { client } = await connect();
    const res = await client.callTool({
      name: "get_stock",
      arguments: { sku: "NOPE" },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      found: false,
      product: null,
    });
  });

  it("get_low_stock_items accepts an explicit null threshold", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({
      name: "get_low_stock_items",
      arguments: { thresholdOverride: null },
    });
    expect(res.isError).toBeFalsy();
    expect(db.calls.at(-1)?.params).toEqual([null]);
  });

  it("rejects out-of-range input before touching the database", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({
      name: "get_top_selling_products",
      arguments: { n: 9999, periodDays: 7 },
    });
    expect(res.isError).toBe(true);
    expect(db.calls).toHaveLength(0);
  });

  it("get_stock_history reconstructs levels backwards from today's quantity", async () => {
    const { client } = await connect();
    const res = await client.callTool({
      name: "get_stock_history",
      arguments: { sku: "SKU-1001", days: 3 },
    });
    // current = 4; sold 1,2,3 -> end-of-day levels: 4+2+3, 4+3, 4
    expect(
      (
        res.structuredContent as { points: { estimatedQuantity: number }[] }
      ).points.map((p) => p.estimatedQuantity),
    ).toEqual([9, 7, 4]);
  });

  it("serves the catalog resource", async () => {
    const { client } = await connect();
    const res = await client.readResource({ uri: "wms://catalog" });
    const text = (res.contents[0] as { text: string }).text;
    expect(JSON.parse(text)).toEqual({
      categories: [{ name: "Tools", products: 3 }],
      locations: ["A-1"],
    });
  });

  it("get_all_stock sorts by quantity by default and by name on request", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({ name: "get_all_stock", arguments: {} });
    expect(res.structuredContent).toEqual({
      items: [
        {
          sku: "SKU-1001",
          name: "Hammer",
          category: "Tools",
          price: 12.5,
          quantityOnHand: 4,
          warehouseLocation: "A-1",
        },
      ],
    });
    expect(db.calls.at(-1)?.text).toContain("quantity_on_hand DESC");

    await client.callTool({
      name: "get_all_stock",
      arguments: { sortBy: "name" },
    });
    expect(db.calls.at(-1)?.text).toContain("p.name ASC");
  });

  it("get_all_stock rejects an unknown sort column (no SQL injection through sortBy)", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({
      name: "get_all_stock",
      arguments: { sortBy: "name; DROP TABLE products" },
    });
    expect(res.isError).toBe(true);
    expect(db.calls).toHaveLength(0);
  });

  it("get_top_selling_products converts numeric strings and passes bound params", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({
      name: "get_top_selling_products",
      arguments: { n: 5, periodDays: 30 },
    });
    expect(res.structuredContent).toEqual({
      periodDays: 30,
      items: [
        {
          sku: "SKU-1001",
          name: "Hammer",
          category: "Tools",
          unitsSold: 9,
          revenue: 112.5,
        },
      ],
    });
    expect(db.calls.at(-1)?.params).toEqual([30, 5]);
    expect((res.content as { text: string }[])[0].text).toContain("Hammer (9)");
  });

  it("get_low_stock_items passes a threshold override", async () => {
    const { client, db } = await connect();
    const res = await client.callTool({
      name: "get_low_stock_items",
      arguments: { thresholdOverride: 25 },
    });
    expect(db.calls.at(-1)?.params).toEqual([25]);
    expect(res.structuredContent).toEqual({
      items: [
        {
          sku: "SKU-1001",
          name: "Hammer",
          category: "Tools",
          quantityOnHand: 4,
          reorderThreshold: 10,
        },
      ],
    });
  });

  it("get_stock_history reports an unknown SKU without erroring", async () => {
    const { client } = await connect();
    const res = await client.callTool({
      name: "get_stock_history",
      arguments: { sku: "NOPE", days: 7 },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      found: false,
      sku: "NOPE",
      currentQuantity: null,
      points: [],
    });
  });

  it.each([
    ["get_stock", { sku: "" }],
    ["get_stock_history", { sku: "SKU-1001", days: 1 }],
    ["get_stock_history", { sku: "SKU-1001", days: 365 }],
    ["get_top_selling_products", { n: 0, periodDays: 7 }],
    ["get_top_selling_products", { n: 5, periodDays: 1.5 }],
    ["get_low_stock_items", { thresholdOverride: -1 }],
  ])("%s rejects invalid input %j before querying", async (name, args) => {
    const { client, db } = await connect();
    const res = await client.callTool({ name, arguments: args });
    expect(res.isError).toBe(true);
    expect(db.calls).toHaveLength(0);
  });

  it.each([
    ["get_stock", { sku: "SKU-1001" }],
    ["get_all_stock", {}],
    ["get_top_selling_products", { n: 5, periodDays: 7 }],
    ["get_low_stock_items", {}],
    ["get_stock_history", { sku: "SKU-1001", days: 7 }],
  ])(
    "%s turns a database failure into a generic tool error",
    async (name, args) => {
      const { log, entries } = memoryLogger();
      const failing: Queryable = {
        async query() {
          throw new Error(
            'password authentication failed for user "wms_mcp_ro" at db.internal:6543',
          );
        },
      };
      const { client } = await connect(
        failing as ReturnType<typeof fakeDb>,
        log,
      );
      const res = await client.callTool({ name, arguments: args });
      const text = JSON.stringify(res);
      expect(res.isError).toBe(true);
      expect(text).toContain("database query did not complete");
      expect(text).not.toContain("db.internal");
      expect(text).not.toContain("wms_mcp_ro");
      // The real cause is kept server-side, as one structured line.
      expect(entries).toEqual([
        expect.objectContaining({
          level: "error",
          msg: "tool call failed",
          tool: name,
          durationMs: expect.any(Number),
        }),
      ]);
      expect(JSON.stringify(entries)).toContain("db.internal");
    },
  );

  it("logs one line per successful tool call with its duration", async () => {
    const { log, entries } = memoryLogger();
    const { client } = await connect(fakeDb(), log);
    await client.callTool({
      name: "get_stock",
      arguments: { sku: "SKU-1001" },
    });
    expect(entries).toEqual([
      expect.objectContaining({
        level: "info",
        msg: "tool call",
        tool: "get_stock",
        durationMs: expect.any(Number),
      }),
    ]);
  });

  it("every successful tool result matches its shared output contract", async () => {
    const { toolOutputSchemas } = await import("wms-contracts");
    const { client } = await connect();
    const calls: [keyof typeof toolOutputSchemas, Record<string, unknown>][] = [
      ["get_stock", { sku: "SKU-1001" }],
      ["get_all_stock", {}],
      ["get_top_selling_products", { n: 5, periodDays: 7 }],
      ["get_low_stock_items", {}],
      ["get_stock_history", { sku: "SKU-1001", days: 3 }],
    ];
    for (const [name, args] of calls) {
      const res = await client.callTool({ name, arguments: args });
      expect(
        toolOutputSchemas[name].safeParse(res.structuredContent).success,
      ).toBe(true);
    }
  });
});
