/**
 * @jest-environment jsdom
 */
import { fireEvent, screen, within } from '@testing-library/react';

import { ToolResult } from './tool-result';
import type { AnyToolPart } from '@/lib/tool-parts';
import { renderWithChat } from '@/test/render';
import { mcpResult, TOOL_FIXTURES } from '@/test/tool-fixtures';

function done(toolName: string, structuredContent: unknown): AnyToolPart {
  return {
    type: 'dynamic-tool',
    toolName,
    toolCallId: `call-${toolName}`,
    state: 'output-available',
    input: {},
    output: mcpResult(structuredContent),
  } as AnyToolPart;
}

const HISTORY_ASK = 'Show the stock trend for SKU-1001 over the last 30 days';

describe('ToolResult states', () => {
  it('shows a skeleton while the tool runs', () => {
    renderWithChat(
      <ToolResult
        part={
          {
            type: 'dynamic-tool',
            toolName: 'get_low_stock_items',
            toolCallId: 'c',
            state: 'input-available',
            input: {},
          } as AnyToolPart
        }
      />
    );
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Below reorder threshold' })).toBeTruthy();
  });

  it('shows a generic error with details and a working retry', () => {
    const { actions } = renderWithChat(
      <ToolResult
        part={
          {
            type: 'dynamic-tool',
            toolName: 'get_stock',
            toolCallId: 'c',
            state: 'output-error',
            input: {},
            errorText: 'connect ECONNREFUSED',
          } as AnyToolPart
        }
      />
    );
    expect(screen.getByRole('alert').textContent).toContain('This lookup failed.');
    expect(screen.getByText('connect ECONNREFUSED')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(actions.retry).toHaveBeenCalled();
  });

  it.each([
    ['get_stock', { found: true, sku: 'X', product: { sku: 'X' } }],
    ['get_all_stock', { items: [{ sku: 1 }] }],
    ['get_top_selling_products', { items: [] }],
    ['get_low_stock_items', null],
    ['get_stock_history', { found: true, sku: 'X', currentQuantity: 1, points: [{ date: 1 }] }],
  ])('refuses to paint invalid %s data', (toolName, data) => {
    renderWithChat(<ToolResult part={done(toolName, data)} />);
    expect(screen.getByRole('alert').textContent).toContain('unexpected format');
  });

  it('renders nothing for tools without a component', () => {
    const { container } = renderWithChat(<ToolResult part={done('unknown_tool', {})} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('get_stock -> StockCard', () => {
  it('shows level vs. threshold and asks for the trend', () => {
    const { actions } = renderWithChat(
      <ToolResult part={done('get_stock', TOOL_FIXTURES.get_stock)} />
    );
    expect(screen.getByText('Cordless Drill')).toBeTruthy();
    expect(screen.getByText('Low')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: '4 on hand; reorder threshold 12' });
    expect(meter.getAttribute('aria-valuenow')).toBe('4');
    fireEvent.click(screen.getByRole('button', { name: 'View 30-day trend' }));
    expect(actions.ask).toHaveBeenCalledWith(HISTORY_ASK);
  });

  it('says so when the SKU does not exist', () => {
    renderWithChat(
      <ToolResult part={done('get_stock', { found: false, sku: 'NOPE', product: null })} />
    );
    expect(screen.getByText('No product found with SKU NOPE.')).toBeTruthy();
  });

  it('disables follow-ups while a reply is streaming', () => {
    renderWithChat(<ToolResult part={done('get_stock', TOOL_FIXTURES.get_stock)} />, {
      isBusy: true,
    });
    expect(
      (screen.getByRole('button', { name: 'View 30-day trend' }) as HTMLButtonElement).disabled
    ).toBe(true);
  });
});

describe('get_low_stock_items -> LowStockTable', () => {
  it('lists the most urgent first with severity badges', () => {
    renderWithChat(
      <ToolResult part={done('get_low_stock_items', TOOL_FIXTURES.get_low_stock_items)} />
    );
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Hard Hat');
    expect(rows[0].textContent).toContain('Out');
    expect(rows[1].textContent).toContain('Cordless Drill');
    expect(rows[1].textContent).toContain('Low');
    expect(rows[1].textContent).toContain('4 / 12');
  });

  it('asks for a row trend', () => {
    const { actions } = renderWithChat(
      <ToolResult part={done('get_low_stock_items', TOOL_FIXTURES.get_low_stock_items)} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'View stock trend for SKU-1001' }));
    expect(actions.ask).toHaveBeenCalledWith(HISTORY_ASK);
  });

  it('has an empty state', () => {
    renderWithChat(<ToolResult part={done('get_low_stock_items', { items: [] })} />);
    expect(screen.getByText('Everything is above its reorder threshold.')).toBeTruthy();
  });
});

describe('get_all_stock -> AllStockTable', () => {
  it('is sortable and searchable', () => {
    renderWithChat(<ToolResult part={done('get_all_stock', TOOL_FIXTURES.get_all_stock)} />);
    const names = () =>
      within(screen.getByRole('table'))
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.querySelector('td')?.textContent);

    // Numeric columns sort descending first.
    fireEvent.click(screen.getByRole('button', { name: /On hand/ }));
    expect(names()[0]).toContain('Packing Tape');
    fireEvent.click(screen.getByRole('button', { name: /On hand/ }));
    expect(names()[0]).toContain('Cordless Drill');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SKU-1007' } });
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('Barcode Scanner');
  });
});

describe('get_top_selling_products -> TopSellersChart', () => {
  it('draws one accessible bar per product with a data-table alternative', () => {
    renderWithChat(
      <ToolResult part={done('get_top_selling_products', TOOL_FIXTURES.get_top_selling_products)} />
    );
    expect(
      screen.getByRole('img', {
        name: 'Bar chart: top 3 products by units sold in the last 30 days',
      })
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Show stock trend/ })).toHaveLength(3);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4);
  });

  it('asks for the trend on click and on Enter', () => {
    const { actions } = renderWithChat(
      <ToolResult part={done('get_top_selling_products', TOOL_FIXTURES.get_top_selling_products)} />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Packing Tape/ }));
    expect(actions.ask).toHaveBeenLastCalledWith(
      'Show the stock trend for SKU-1012 over the last 30 days'
    );
    fireEvent.keyDown(screen.getByRole('button', { name: /^Cordless Drill/ }), { key: 'Enter' });
    expect(actions.ask).toHaveBeenLastCalledWith(HISTORY_ASK);
  });

  it('ignores bar clicks while busy', () => {
    const { actions } = renderWithChat(
      <ToolResult
        part={done('get_top_selling_products', TOOL_FIXTURES.get_top_selling_products)}
      />,
      { isBusy: true }
    );
    fireEvent.click(screen.getByRole('button', { name: /^Packing Tape/ }));
    expect(actions.ask).not.toHaveBeenCalled();
  });

  it('has an empty state', () => {
    renderWithChat(
      <ToolResult part={done('get_top_selling_products', { periodDays: 7, items: [] })} />
    );
    expect(screen.getByText('No sales in the last 7 days.')).toBeTruthy();
  });
});

describe('get_stock_history -> StockHistoryChart', () => {
  it('is labelled as estimated and describable', () => {
    renderWithChat(
      <ToolResult part={done('get_stock_history', TOOL_FIXTURES.get_stock_history)} />
    );
    expect(screen.getByText('Estimated')).toBeTruthy();
    const chart = screen.getByRole('img', {
      name: 'Line chart: estimated daily stock level for SKU-1001 over 4 days',
    });
    expect(chart.querySelector('desc')?.textContent).toBe(
      'Estimated level went from 13 to 4; 11 units sold in total.'
    );
    expect(chart.querySelectorAll('path')).toHaveLength(2);
  });

  it('moves a tooltip with the arrow keys', () => {
    renderWithChat(
      <ToolResult part={done('get_stock_history', TOOL_FIXTURES.get_stock_history)} />
    );
    const chart = screen.getByRole('img', { name: /Line chart/ });
    fireEvent.keyDown(chart, { key: 'End' });
    expect(screen.getByRole('status').textContent).toContain('Dec 13, 2026');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toContain('Est. level: 10');
    fireEvent.blur(chart);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reports an unknown SKU', () => {
    renderWithChat(
      <ToolResult
        part={done('get_stock_history', {
          found: false,
          sku: 'NOPE',
          currentQuantity: null,
          points: [],
        })}
      />
    );
    expect(screen.getByText('No product found with SKU NOPE.')).toBeTruthy();
  });
});
