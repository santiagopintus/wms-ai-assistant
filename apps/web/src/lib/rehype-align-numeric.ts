// Rehype plugin that right-aligns the numeric columns of markdown tables. The
// model rarely writes GFM alignment markers, so columns are detected from their
// content instead.

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const NUMERIC = /^[-+]?(?:US)?[$€£]?\s?\d[\d.,]*\s?%?$/;
const EMPTY = /^(?:|-|—|n\/a)$/i;
const NUMERIC_CLASS = 'text-right tabular-nums';

function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(textOf).join('');
}

function elements(node: HastNode, ...tagNames: string[]): HastNode[] {
  return (node.children ?? []).filter(
    (child) => child.type === 'element' && tagNames.includes(child.tagName ?? '')
  );
}

function alignTable(table: HastNode) {
  const sections = elements(table, 'thead', 'tbody');
  const rows = sections.flatMap((section) => elements(section, 'tr'));
  const bodyRows = sections
    .filter((section) => section.tagName === 'tbody')
    .flatMap((section) => elements(section, 'tr'));
  const columnCount = Math.max(0, ...rows.map((row) => elements(row, 'th', 'td').length));

  for (let column = 0; column < columnCount; column++) {
    const values = bodyRows
      .map((row) => elements(row, 'th', 'td')[column])
      .filter((cell): cell is HastNode => Boolean(cell))
      .map((cell) => textOf(cell).trim())
      .filter((value) => !EMPTY.test(value));

    if (values.length === 0 || !values.every((value) => NUMERIC.test(value))) continue;

    for (const row of rows) {
      const cell = elements(row, 'th', 'td')[column];
      if (cell) cell.properties = { ...cell.properties, className: NUMERIC_CLASS };
    }
  }
}

function visit(node: HastNode) {
  if (node.type === 'element' && node.tagName === 'table') {
    alignTable(node);
    return;
  }
  node.children?.forEach(visit);
}

export function rehypeAlignNumeric() {
  return (tree: HastNode) => visit(tree);
}
