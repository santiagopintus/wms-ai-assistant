'use client';

import type { ComponentType } from 'react';
import type { ToolName, ToolOutputs } from 'wms-contracts';

import { StockCard } from '@/components/generative/stock-card';
import { StockHistoryChart } from '@/components/generative/stock-history-chart';
import { AllStockTable, LowStockTable } from '@/components/generative/stock-tables';
import { ToolError, ToolSkeleton } from '@/components/generative/tool-frame';
import { TopSellersChart } from '@/components/generative/top-sellers-chart';
import { resolveToolPart, type AnyToolPart } from '@/lib/tool-parts';

/**
 * Tool name -> component. Typed against the shared contracts, so renaming a
 * tool or changing its output schema in `wms-contracts` breaks this map.
 */
const TOOL_COMPONENTS: { [K in ToolName]: ComponentType<{ data: ToolOutputs[K] }> } = {
  get_stock: StockCard,
  get_all_stock: AllStockTable,
  get_top_selling_products: TopSellersChart,
  get_low_stock_items: LowStockTable,
  get_stock_history: StockHistoryChart,
};

/** Renders one tool call as a live component: skeleton -> component, or an error with retry. */
export function ToolResult({ part }: { part: AnyToolPart }) {
  const view = resolveToolPart(part);
  if (!view) return null;

  switch (view.status) {
    case 'loading':
      return <ToolSkeleton toolName={view.toolName} />;
    case 'error':
      return <ToolError toolName={view.toolName} message={view.message} />;
    case 'invalid':
      return <ToolError toolName={view.toolName} kind="invalid" />;
    case 'ready': {
      const Component = TOOL_COMPONENTS[view.toolName] as ComponentType<{ data: unknown }>;
      return <Component data={view.data} />;
    }
  }
}
