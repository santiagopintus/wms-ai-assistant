import { z } from "zod";

// Output contracts. Each tool returns an object (MCP structuredContent must
// be an object, not a bare array), so lists are wrapped in `{ items }`.

export const stockLine = z.object({
  sku: z.string(),
  name: z.string(),
  category: z.string(),
  price: z.number(),
  quantityOnHand: z.number(),
  warehouseLocation: z.string().nullable(),
});

export const stockResult = z.object({
  found: z.boolean(),
  sku: z.string(),
  product: stockLine.extend({ reorderThreshold: z.number() }).nullable(),
});

export const allStockResult = z.object({ items: z.array(stockLine) });

export const topSellersResult = z.object({
  periodDays: z.number(),
  items: z.array(
    z.object({
      sku: z.string(),
      name: z.string(),
      category: z.string(),
      unitsSold: z.number(),
      revenue: z.number(),
    }),
  ),
});

export const lowStockResult = z.object({
  items: z.array(
    z.object({
      sku: z.string(),
      name: z.string(),
      category: z.string(),
      quantityOnHand: z.number(),
      reorderThreshold: z.number(),
    }),
  ),
});

export const stockHistoryResult = z.object({
  found: z.boolean(),
  sku: z.string(),
  currentQuantity: z.number().nullable(),
  /** Level is reconstructed from sales; restocks are not recorded in the schema. */
  points: z.array(
    z.object({
      date: z.string(),
      unitsSold: z.number(),
      estimatedQuantity: z.number(),
    }),
  ),
});

// ---- Inferred types -------------------------------------------------------

export type StockLine = z.infer<typeof stockLine>;
export type StockResult = z.infer<typeof stockResult>;
export type AllStockResult = z.infer<typeof allStockResult>;
export type TopSellersResult = z.infer<typeof topSellersResult>;
export type LowStockResult = z.infer<typeof lowStockResult>;
export type StockHistoryResult = z.infer<typeof stockHistoryResult>;

// ---- Tool name -> output schema ------------------------------------------
// Single registry: the UI picks a component and validates `structuredContent`
// with it; the server derives each tool's `outputSchema` from the same objects.

export const toolOutputSchemas = {
  get_stock: stockResult,
  get_all_stock: allStockResult,
  get_top_selling_products: topSellersResult,
  get_low_stock_items: lowStockResult,
  get_stock_history: stockHistoryResult,
} as const;

export type ToolName = keyof typeof toolOutputSchemas;
export type ToolOutputs = {
  [K in ToolName]: z.infer<(typeof toolOutputSchemas)[K]>;
};

export function isToolName(name: string): name is ToolName {
  return Object.prototype.hasOwnProperty.call(toolOutputSchemas, name);
}

/** Validate an MCP tool's structuredContent; returns a zod SafeParse result, or null for unknown tools. */
export function parseToolOutput<K extends ToolName>(name: K, data: unknown) {
  return toolOutputSchemas[name].safeParse(data) as z.SafeParseReturnType<
    unknown,
    ToolOutputs[K]
  >;
}
