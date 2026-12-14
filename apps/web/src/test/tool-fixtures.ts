import type { ToolName, ToolOutputs } from 'wms-contracts';

/** Valid structuredContent for every MCP tool, shaped like apps/mcp-server returns it. */
export const TOOL_FIXTURES: { [K in ToolName]: ToolOutputs[K] } = {
  get_stock: {
    found: true,
    sku: 'SKU-1001',
    product: {
      sku: 'SKU-1001',
      name: 'Cordless Drill',
      category: 'Tools',
      price: 89.5,
      quantityOnHand: 4,
      reorderThreshold: 12,
      warehouseLocation: 'Aisle 3',
    },
  },
  get_all_stock: {
    items: [
      {
        sku: 'SKU-1001',
        name: 'Cordless Drill',
        category: 'Tools',
        price: 89.5,
        quantityOnHand: 4,
        warehouseLocation: 'Aisle 3',
      },
      {
        sku: 'SKU-1007',
        name: 'Barcode Scanner',
        category: 'Electronics',
        price: 120,
        quantityOnHand: 55,
        warehouseLocation: null,
      },
      {
        sku: 'SKU-1012',
        name: 'Packing Tape',
        category: 'Packaging',
        price: 6.25,
        quantityOnHand: 180,
        warehouseLocation: 'Aisle 9',
      },
    ],
  },
  get_top_selling_products: {
    periodDays: 30,
    items: [
      {
        sku: 'SKU-1012',
        name: 'Packing Tape',
        category: 'Packaging',
        unitsSold: 140,
        revenue: 875,
      },
      {
        sku: 'SKU-1001',
        name: 'Cordless Drill',
        category: 'Tools',
        unitsSold: 61,
        revenue: 5459.5,
      },
      { sku: 'SKU-1020', name: 'Work Gloves', category: 'Safety', unitsSold: 33, revenue: 297 },
    ],
  },
  get_low_stock_items: {
    items: [
      {
        sku: 'SKU-1001',
        name: 'Cordless Drill',
        category: 'Tools',
        quantityOnHand: 4,
        reorderThreshold: 12,
      },
      {
        sku: 'SKU-1018',
        name: 'Hard Hat',
        category: 'Safety',
        quantityOnHand: 0,
        reorderThreshold: 15,
      },
    ],
  },
  get_stock_history: {
    found: true,
    sku: 'SKU-1001',
    currentQuantity: 4,
    points: [
      { date: '2026-12-10', unitsSold: 2, estimatedQuantity: 13 },
      { date: '2026-12-11', unitsSold: 3, estimatedQuantity: 10 },
      { date: '2026-12-12', unitsSold: 0, estimatedQuantity: 10 },
      { date: '2026-12-13', unitsSold: 6, estimatedQuantity: 4 },
    ],
  },
};

/** The MCP CallToolResult the backend forwards as the tool output. */
export function mcpResult(structuredContent: unknown, text = 'summary', isError = false) {
  return { content: [{ type: 'text', text }], structuredContent, ...(isError ? { isError } : {}) };
}
