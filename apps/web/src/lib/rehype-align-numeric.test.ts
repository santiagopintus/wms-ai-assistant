import { rehypeAlignNumeric } from './rehype-align-numeric';

function text(value: string) {
  return { type: 'text', value };
}

function cell(tagName: 'th' | 'td', value: string) {
  return { type: 'element', tagName, properties: {}, children: [text(value)] };
}

function row(tagName: 'th' | 'td', values: string[]) {
  return { type: 'element', tagName: 'tr', children: values.map((v) => cell(tagName, v)) };
}

function tableTree(header: string[], body: string[][]) {
  return {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'table',
        children: [
          { type: 'element', tagName: 'thead', children: [row('th', header)] },
          { type: 'element', tagName: 'tbody', children: body.map((r) => row('td', r)) },
        ],
      },
    ],
  };
}

function classNames(tree: ReturnType<typeof tableTree>) {
  const [thead, tbody] = tree.children[0].children;
  return [...thead.children, ...tbody.children].map((r) =>
    r.children.map((c) => (c.properties as { className?: string }).className ?? null)
  );
}

const NUMERIC = 'text-right tabular-nums';

describe('rehypeAlignNumeric', () => {
  it('right-aligns numeric columns and their header, leaving text columns alone', () => {
    const tree = tableTree(
      ['Name', 'Price'],
      [
        ['Pallet', '$24.50'],
        ['Tape', '$1,200'],
      ]
    );

    rehypeAlignNumeric()(tree);

    expect(classNames(tree)).toEqual([
      [null, NUMERIC],
      [null, NUMERIC],
      [null, NUMERIC],
    ]);
  });

  it('does not treat a column with any non-numeric value as numeric', () => {
    const tree = tableTree(['SKU'], [['1042'], ['SKU-1187']]);

    rehypeAlignNumeric()(tree);

    expect(classNames(tree)).toEqual([[null], [null], [null]]);
  });

  it('ignores placeholder cells when deciding', () => {
    const tree = tableTree(['Qty'], [['12'], ['—']]);

    rehypeAlignNumeric()(tree);

    expect(classNames(tree)).toEqual([[NUMERIC], [NUMERIC], [NUMERIC]]);
  });

  it('leaves a column with only placeholders alone', () => {
    const tree = tableTree(['Qty'], [['—']]);

    rehypeAlignNumeric()(tree);

    expect(classNames(tree)).toEqual([[null], [null]]);
  });
});
