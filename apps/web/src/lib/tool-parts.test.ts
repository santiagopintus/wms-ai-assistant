import type { UIMessage } from 'ai';

import { hasVisibleContent, messageText, resolveToolPart, type AnyToolPart } from './tool-parts';
import { mcpResult, TOOL_FIXTURES } from '@/test/tool-fixtures';

function dynamicPart(toolName: string, rest: Record<string, unknown>): AnyToolPart {
  return { type: 'dynamic-tool', toolName, toolCallId: 'c1', input: {}, ...rest } as AnyToolPart;
}

describe('resolveToolPart', () => {
  it.each(['input-streaming', 'input-available'])('is loading while %s', (state) => {
    expect(resolveToolPart(dynamicPart('get_stock', { state }))).toEqual({
      status: 'loading',
      toolName: 'get_stock',
    });
  });

  it('validates structuredContent against the shared contract', () => {
    const view = resolveToolPart(
      dynamicPart('get_low_stock_items', {
        state: 'output-available',
        output: mcpResult(TOOL_FIXTURES.get_low_stock_items),
      })
    );
    expect(view).toEqual({
      status: 'ready',
      toolName: 'get_low_stock_items',
      data: TOOL_FIXTURES.get_low_stock_items,
    });
  });

  it('flags output that breaks the contract instead of rendering it', () => {
    const view = resolveToolPart(
      dynamicPart('get_stock', {
        state: 'output-available',
        output: mcpResult({ found: 'yes', product: { sku: 1 } }),
      })
    );
    expect(view).toEqual({ status: 'invalid', toolName: 'get_stock' });
  });

  it('flags output without structuredContent as invalid', () => {
    const view = resolveToolPart(
      dynamicPart('get_all_stock', { state: 'output-available', output: { content: [] } })
    );
    expect(view?.status).toBe('invalid');
  });

  it('treats an MCP isError result as a tool error with its text', () => {
    const view = resolveToolPart(
      dynamicPart('get_top_selling_products', {
        state: 'output-available',
        output: mcpResult(undefined, 'Input validation error', true),
      })
    );
    expect(view).toEqual({
      status: 'error',
      toolName: 'get_top_selling_products',
      message: 'Input validation error',
    });
  });

  it('passes through output-error from the stream', () => {
    const view = resolveToolPart(
      dynamicPart('get_stock_history', { state: 'output-error', errorText: 'boom' })
    );
    expect(view).toEqual({ status: 'error', toolName: 'get_stock_history', message: 'boom' });
  });

  it('handles statically typed tool-<name> parts too', () => {
    const part = {
      type: 'tool-get_stock',
      toolCallId: 'c2',
      state: 'output-available',
      input: { sku: 'SKU-1001' },
      output: mcpResult(TOOL_FIXTURES.get_stock),
    } as unknown as AnyToolPart;
    expect(resolveToolPart(part)?.status).toBe('ready');
  });

  it('ignores tools that have no component', () => {
    expect(
      resolveToolPart(dynamicPart('delete_everything', { state: 'input-available' }))
    ).toBeNull();
  });
});

describe('message helpers', () => {
  const toolOnly: UIMessage = {
    id: 'a',
    role: 'assistant',
    parts: [
      { type: 'step-start' },
      dynamicPart('get_stock', { state: 'input-available' }) as UIMessage['parts'][number],
    ],
  };

  it('shows tool-only messages before their text arrives', () => {
    expect(messageText(toolOnly)).toBe('');
    expect(hasVisibleContent(toolOnly)).toBe(true);
  });

  it('hides messages with nothing renderable', () => {
    const empty: UIMessage = { id: 'b', role: 'assistant', parts: [{ type: 'step-start' }] };
    const unknownTool: UIMessage = {
      id: 'c',
      role: 'assistant',
      parts: [dynamicPart('other', { state: 'input-available' }) as UIMessage['parts'][number]],
    };
    expect(hasVisibleContent(empty)).toBe(false);
    expect(hasVisibleContent(unknownTool)).toBe(false);
  });
});
