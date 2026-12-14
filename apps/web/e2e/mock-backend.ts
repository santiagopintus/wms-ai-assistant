import type { Page, Route } from '@playwright/test';

import { mcpResult, TOOL_FIXTURES } from '../src/test/tool-fixtures';

/** Never resolves to a real server: every request to it is fulfilled below. */
export const E2E_BACKEND_URL = 'http://backend.e2e.test';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

interface Scenario {
  match: RegExp;
  toolName: string;
  input: Record<string, unknown>;
  /** structuredContent the "MCP server" returns. */
  output: unknown;
  reply: string;
}

/**
 * The simulated LLM: picks one tool call + reply from the last user message.
 * Same wire format as apps/backend's /api/chat (AI SDK UI message stream,
 * MCP tools as dynamic tools whose output is the CallToolResult).
 */
export const SCENARIOS: Scenario[] = [
  {
    match: /low on stock|below|bajo/i,
    toolName: 'get_low_stock_items',
    input: { thresholdOverride: null },
    output: TOOL_FIXTURES.get_low_stock_items,
    reply: 'Two products need restocking; **Hard Hat** is out of stock.',
  },
  {
    match: /best sellers|top/i,
    toolName: 'get_top_selling_products',
    input: { n: 5, periodDays: 30 },
    output: TOOL_FIXTURES.get_top_selling_products,
    reply: 'Packing Tape leads with 140 units.',
  },
  {
    match: /trend|tendencia/i,
    toolName: 'get_stock_history',
    input: { sku: 'SKU-1001', days: 30 },
    output: TOOL_FIXTURES.get_stock_history,
    reply: 'Estimated stock fell from 13 to 4.',
  },
  {
    match: /full inventory/i,
    toolName: 'get_all_stock',
    input: { sortBy: null },
    output: TOOL_FIXTURES.get_all_stock,
    reply: 'Here is the full inventory.',
  },
  {
    match: /broken contract/i,
    toolName: 'get_low_stock_items',
    input: {},
    output: { items: [{ sku: 42 }] },
    reply: 'Something looks off.',
  },
];

function sse(chunks: unknown[]) {
  return [...chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`), 'data: [DONE]\n\n'].join('');
}

export function chatStream(scenario: Scenario, callId = 'call-1') {
  return sse([
    { type: 'start' },
    { type: 'start-step' },
    {
      type: 'tool-input-available',
      toolCallId: callId,
      toolName: scenario.toolName,
      input: scenario.input,
      dynamic: true,
    },
    {
      type: 'tool-output-available',
      toolCallId: callId,
      output: { ...mcpResult(scenario.output), isError: false },
      dynamic: true,
    },
    { type: 'finish-step' },
    { type: 'start-step' },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: scenario.reply },
    { type: 'text-end', id: 't1' },
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ]);
}

function lastUserText(body: {
  messages?: { role: string; parts: { type: string; text?: string }[] }[];
}) {
  const last = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user');
  return last?.parts.map((p) => p.text ?? '').join('') ?? '';
}

/** Install the fake backend on a page. Returns the questions the "LLM" received. */
export async function mockBackend(page: Page) {
  const questions: string[] = [];

  // Keep runs hermetic: no analytics or other third-party calls.
  await page.route(/^https?:\/\/(?!localhost|backend\.e2e\.test)/, (route) => route.abort());

  await page.route(`${E2E_BACKEND_URL}/**`, async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS });
    }
    if (path === '/api/chat') {
      const question = lastUserText(request.postDataJSON());
      questions.push(question);
      const scenario = SCENARIOS.find((s) => s.match.test(question));
      if (!scenario) return route.fulfill({ status: 500, headers: CORS, body: 'no scenario' });
      return route.fulfill({
        status: 200,
        headers: {
          ...CORS,
          'content-type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
        body: chatStream(scenario, `call-${questions.length}`),
      });
    }
    // Dashboard tables: empty is enough for chat tests.
    return route.fulfill({ status: 200, headers: CORS, json: [] });
  });

  return questions;
}
