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
