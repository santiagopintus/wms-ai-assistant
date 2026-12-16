import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Queryable } from "./lib/db.js";
import { errorFields, logger as rootLogger, type Logger } from "./lib/log.js";
import * as q from "./queries.js";
import {
  allStockResult,
  lowStockResult,
  stockHistoryResult,
  stockResult,
  topSellersResult,
} from "wms-contracts";

// Everything here is read-only; annotate so clients can skip confirmations.
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

function result<T extends Record<string, unknown>>(
  structuredContent: T,
  summary: string,
) {
  return {
    // Short text for the model / non-UI clients; full data for rich UIs.
    content: [{ type: "text" as const, text: summary }],
    structuredContent,
  };
}

/**
 * Database failures become a generic tool error: the model and the UI learn
 * that the lookup failed, never hostnames, SQL or schema details. The real
 * error is logged server-side. (Input validation errors are produced by the
 * SDK before the handler runs and stay descriptive, so the model can retry.)
 */
function guarded<A extends unknown[], R>(
  log: Logger,
  tool: string,
  handler: (...args: A) => Promise<R>,
) {
  return async (...args: A) => {
    const start = performance.now();
    const durationMs = () => Math.round(performance.now() - start);
    try {
      const out = await handler(...args);
      log.info("tool call", { tool, durationMs: durationMs() });
      return out;
    } catch (error) {
      log.error("tool call failed", {
        tool,
        durationMs: durationMs(),
        ...errorFields(error),
      });
      return {
        content: [
          {
            type: "text" as const,
            text: `${tool} failed: the warehouse database query did not complete.`,
          },
        ],
        isError: true,
      };
    }
  };
}

export interface ServerOptions {
  /** Request-scoped logger (HTTP) or the process logger (stdio). */
  log?: Logger;
}

export function createServer(
  db: Queryable,
  { log = rootLogger }: ServerOptions = {},
): McpServer {
  const server = new McpServer({ name: "wms-mcp", version: "0.1.0" });

  server.registerTool(
    "get_stock",
    {
      title: "Get stock for a SKU",
      description:
        "Look up current stock (quantity on hand, location, price, reorder threshold) for a single product by SKU.",
      inputSchema: {
        sku: z.string().min(1).describe("Product SKU, e.g. SKU-1001"),
      },
      outputSchema: stockResult.shape,
      annotations: READ_ONLY,
    },
    guarded(log, "get_stock", async ({ sku }) => {
      const product = await q.getStock(db, sku);
      return result(
        { found: product !== null, sku, product },
        product
          ? `${product.name} (${sku}): ${product.quantityOnHand} on hand, reorder at ${product.reorderThreshold}.`
          : `No product found with SKU "${sku}".`,
      );
    }),
  );

  server.registerTool(
    "get_all_stock",
    {
      title: "List full inventory",
      description:
        "List every product with stock quantity, category, price and location (the full inventory, not just low stock).",
      inputSchema: {
        sortBy: z
          .enum(["quantity", "name"])
          .nullish()
          .describe("'quantity' (highest first, default) or 'name' (A-Z)"),
      },
      outputSchema: allStockResult.shape,
      annotations: READ_ONLY,
    },
    guarded(log, "get_all_stock", async ({ sortBy }) => {
      const items = await q.getAllStock(db, sortBy ?? "quantity");
      return result({ items }, `${items.length} products in inventory.`);
    }),
  );

  server.registerTool(
    "get_top_selling_products",
    {
      title: "Top selling products",
      description: "Best-selling products by units sold over a recent period.",
      inputSchema: {
        n: z
          .number()
          .int()
          .min(1)
          .max(50)
          .describe("How many products to return"),
        periodDays: z
          .number()
          .int()
          .min(1)
          .max(365)
          .describe("Look back this many days"),
      },
      outputSchema: topSellersResult.shape,
      annotations: READ_ONLY,
    },
    guarded(log, "get_top_selling_products", async ({ n, periodDays }) => {
      const items = await q.getTopSellingProducts(db, n, periodDays);
      return result(
        { periodDays, items },
        items.length
          ? `Top ${items.length} in the last ${periodDays} days: ` +
              items.map((i) => `${i.name} (${i.unitsSold})`).join(", ")
          : `No sales in the last ${periodDays} days.`,
      );
    }),
  );

  server.registerTool(
    "get_low_stock_items",
    {
      title: "Low stock items",
      description:
        "Products at or below their reorder threshold (or a custom threshold), to decide what to restock.",
      inputSchema: {
        // Groq-style models send explicit null for omitted optionals.
        thresholdOverride: z
          .number()
          .int()
          .nonnegative()
          .nullish()
          .describe(
            "Use this quantity instead of each product's own reorder threshold",
          ),
      },
      outputSchema: lowStockResult.shape,
      annotations: READ_ONLY,
    },
    guarded(log, "get_low_stock_items", async ({ thresholdOverride }) => {
      const items = await q.getLowStockItems(
        db,
        thresholdOverride ?? undefined,
      );
      return result(
        { items },
        items.length
          ? `${items.length} products need restocking: ` +
              items
                .slice(0, 10)
                .map(
                  (i) => `${i.sku} (${i.quantityOnHand}/${i.reorderThreshold})`,
                )
                .join(", ") +
              (items.length > 10 ? ", …" : "")
          : "No products are below their reorder threshold.",
      );
    }),
  );

  server.registerTool(
    "get_stock_history",
    {
      title: "Stock history for a SKU",
      description:
        "Daily units sold and ESTIMATED stock level for a SKU over the last N days (for trend charts). Levels are reconstructed from sales; restocks are not recorded.",
      inputSchema: {
        sku: z.string().min(1).describe("Product SKU"),
        days: z
          .number()
          .int()
          .min(2)
          .max(180)
          .describe("Number of days of history"),
      },
      outputSchema: stockHistoryResult.shape,
      annotations: READ_ONLY,
    },
    guarded(log, "get_stock_history", async ({ sku, days }) => {
      const history = await q.getStockHistory(db, sku, days);
      if (!history) {
        return result(
          { found: false, sku, currentQuantity: null, points: [] },
          `No product found with SKU "${sku}".`,
        );
      }
      const sold = history.points.reduce((s, p) => s + p.unitsSold, 0);
      return result(
        { found: true, sku, ...history },
        `${sku}: ${history.currentQuantity} on hand now; ${sold} units sold over ${days} days.`,
      );
    }),
  );

  server.registerResource(
    "catalog",
    "wms://catalog",
    {
      title: "Warehouse catalog",
      description:
        "Product categories and warehouse locations that exist in the data.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(await q.getCatalog(db), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "product",
    new ResourceTemplate("wms://product/{sku}", { list: undefined }),
    {
      title: "Product by SKU",
      description: "Current stock record for one product.",
      mimeType: "application/json",
    },
    async (uri, { sku }) => {
      const product = await q.getStock(db, String(sku));
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(product),
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "weekly_restock_review",
    {
      title: "Weekly restock review",
      description:
        "Review what is low on stock and what sold best, then propose a restock plan.",
      argsSchema: {
        periodDays: z
          .string()
          .optional()
          .describe("Sales window in days (default 7)"),
      },
    },
    ({ periodDays }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              `Do a restock review. 1) Call get_low_stock_items. 2) Call get_top_selling_products ` +
              `for the last ${periodDays ?? "7"} days. 3) Cross-reference both lists and propose ` +
              `which SKUs to reorder first and why. Do not invent quantities.`,
          },
        },
      ],
    }),
  );

  return server;
}
