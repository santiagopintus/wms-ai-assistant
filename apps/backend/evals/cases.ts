/**
 * Lightweight tool-selection evals: does the model pick the right MCP tool
 * with sane arguments? Run manually before each release (npm run evals -w backend);
 * Groq-hosted models occasionally send null or malformed arguments.
 */
export interface EvalCase {
  question: string;
  /** Expected first tool call. */
  tool: string;
  /** Optional check on the arguments the model sent. */
  args?: (args: Record<string, unknown>) => boolean;
}

const sku1001 = (a: Record<string, unknown>) =>
  String(a.sku).toUpperCase() === "SKU-1001";

export const CASES: EvalCase[] = [
  {
    question: "What's our stock of SKU-1001?",
    tool: "get_stock",
    args: sku1001,
  },
  {
    question: "How many units of sku-1001 do we have and where are they?",
    tool: "get_stock",
    args: sku1001,
  },
  {
    question: "¿Cuánto stock hay del SKU-1001?",
    tool: "get_stock",
    args: sku1001,
  },
  { question: "Which items are low on stock?", tool: "get_low_stock_items" },
  { question: "What should I reorder this week?", tool: "get_low_stock_items" },
  {
    question: "¿Qué productos están bajo el umbral de reposición?",
    tool: "get_low_stock_items",
  },
  {
    question: "Which products have fewer than 50 units?",
    tool: "get_low_stock_items",
    args: (a) => a.thresholdOverride === 50,
  },
  {
    question: "What are the top 5 best sellers this month?",
    tool: "get_top_selling_products",
    args: (a) =>
      a.n === 5 &&
      typeof a.periodDays === "number" &&
      a.periodDays >= 28 &&
      a.periodDays <= 31,
  },
  {
    question: "Top 3 products by units sold in the last week",
    tool: "get_top_selling_products",
    args: (a) => a.n === 3 && a.periodDays === 7,
  },
  {
    question:
      "¿Cuáles fueron los 10 productos más vendidos en los últimos 90 días?",
    tool: "get_top_selling_products",
    args: (a) => a.n === 10 && a.periodDays === 90,
  },
  { question: "Show me the full inventory", tool: "get_all_stock" },
  {
    question: "List every product alphabetically with its quantity",
    tool: "get_all_stock",
    args: (a) => a.sortBy === "name",
  },
  {
    question: "Show the stock trend for SKU-1001 over the last 30 days",
    tool: "get_stock_history",
    args: (a) => sku1001(a) && a.days === 30,
  },
  {
    question: "How has SKU-1001 been selling over the past two weeks?",
    tool: "get_stock_history",
    args: (a) => sku1001(a) && a.days === 14,
  },
];
