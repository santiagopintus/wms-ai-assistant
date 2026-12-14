import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Queryable } from "./lib/db.js";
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
function fakeDb(): Queryable & { calls: { text: string; params?: unknown[] }[] } {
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
        return { rows: [{ sku: "SKU-1001", name: "Hammer", category: "Tools", units_sold: "9", revenue: "112.5" }] } as never;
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

async function connect(db = fakeDb()) {
  const server = createServer(db);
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
    expect((await client.listResources()).resources.map((r) => r.uri)).toContain("wms://catalog");
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain("weekly_restock_review");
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
    const res = await client.callTool({ name: "get_stock", arguments: { sku: "SKU-1001" } });
    expect(res.structuredContent).toMatchObject({
      found: true,
      product: { sku: "SKU-1001", quantityOnHand: 4, reorderThreshold: 10 },
    });
  });

  it("get_stock reports an unknown SKU without erroring", async () => {
    const { client } = await connect();
    const res = await client.callTool({ name: "get_stock", arguments: { sku: "NOPE" } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ found: false, product: null });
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
    expect((res.structuredContent as { points: { estimatedQuantity: number }[] }).points.map((p) => p.estimatedQuantity)).toEqual([9, 7, 4]);
  });

  it("serves the catalog resource", async () => {
    const { client } = await connect();
    const res = await client.readResource({ uri: "wms://catalog" });
    const text = (res.contents[0] as { text: string }).text;
    expect(JSON.parse(text)).toEqual({ categories: [{ name: "Tools", products: 3 }], locations: ["A-1"] });
  });
});
