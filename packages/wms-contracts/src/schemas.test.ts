import {
  isToolName,
  parseToolOutput,
  toolOutputSchemas,
  type ToolName,
} from "./index";

const line = {
  sku: "SKU-1",
  name: "Hammer",
  category: "Tools",
  price: 1,
  quantityOnHand: 2,
  warehouseLocation: null,
};

const valid: Record<ToolName, unknown> = {
  get_stock: {
    found: true,
    sku: "SKU-1",
    product: { ...line, reorderThreshold: 5 },
  },
  get_all_stock: { items: [line] },
  get_top_selling_products: {
    periodDays: 7,
    items: [
      {
        sku: "SKU-1",
        name: "Hammer",
        category: "Tools",
        unitsSold: 3,
        revenue: 9,
      },
    ],
  },
  get_low_stock_items: {
    items: [
      {
        sku: "SKU-1",
        name: "Hammer",
        category: "Tools",
        quantityOnHand: 1,
        reorderThreshold: 5,
      },
    ],
  },
  get_stock_history: {
    found: true,
    sku: "SKU-1",
    currentQuantity: 2,
    points: [{ date: "2026-01-01", unitsSold: 1, estimatedQuantity: 3 }],
  },
};

const invalid: Record<ToolName, unknown> = {
  get_stock: { found: "yes", sku: "SKU-1", product: null },
  get_all_stock: { items: [{ ...line, price: "12" }] },
  get_top_selling_products: { periodDays: 7, items: [{ sku: "SKU-1" }] },
  get_low_stock_items: { items: "none" },
  get_stock_history: {
    found: true,
    sku: "SKU-1",
    currentQuantity: 2,
    points: [{ date: 1 }],
  },
};

describe("wms-contracts", () => {
  it.each(Object.keys(toolOutputSchemas) as ToolName[])(
    "%s accepts a valid fixture",
    (name) => {
      expect(parseToolOutput(name, valid[name]).success).toBe(true);
    },
  );

  it.each(Object.keys(toolOutputSchemas) as ToolName[])(
    "%s rejects an invalid fixture",
    (name) => {
      expect(parseToolOutput(name, invalid[name]).success).toBe(false);
    },
  );

  it("identifies known tool names only", () => {
    expect(isToolName("get_stock")).toBe(true);
    expect(isToolName("toString")).toBe(false);
  });
});
