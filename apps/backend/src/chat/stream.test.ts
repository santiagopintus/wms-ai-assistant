import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { experimental_createMCPClient as createMCPClient } from '@ai-sdk/mcp';
import type { UIMessage } from 'ai';
import { MockLanguageModelV2, simulateReadableStream } from 'ai/test';
import { McpUnavailableError } from '../lib/mcp.js';
import { createChatHandler, FULL_TURNS, MAX_HISTORY_MESSAGES, trimHistory } from './stream.js';

// Deterministic end-to-end test of the chat route: an in-memory MCP server
// (same tool name/shape as apps/mcp-server) <-> real MCP client <-> streamText
// with a scripted model. No network, database, or Groq key needed.

const PRODUCT = {
  sku: 'SKU-1001',
  name: 'Hammer',
  quantityOnHand: 4,
  reorderThreshold: 10,
};

async function fakeMcpClient() {
  const server = new McpServer({ name: 'fake-wms', version: '0.0.0' });
  server.registerTool(
    'get_stock',
    {
      description: 'Look up stock for a SKU',
      inputSchema: { sku: z.string() },
      outputSchema: {
        found: z.boolean(),
        product: z.object({
          sku: z.string(),
          name: z.string(),
          quantityOnHand: z.number(),
          reorderThreshold: z.number(),
        }),
      },
    },
    async () => ({
      content: [{ type: 'text' as const, text: 'Hammer (SKU-1001): 4 on hand.' }],
      structuredContent: { found: true, product: PRODUCT },
    })
  );
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  return createMCPClient({ transport: b as never });
}

const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

function scriptedModel() {
  let step = 0;
  return new MockLanguageModelV2({
    doStream: async () => {
      step++;
      const chunks =
        step === 1
          ? [
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: 'c1',
                toolName: 'get_stock',
                input: JSON.stringify({ sku: 'SKU-1001' }),
              },
              { type: 'finish', finishReason: 'tool-calls', usage },
            ]
          : [
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: 'Hammer is low.' },
              { type: 'text-end', id: 't' },
              { type: 'finish', finishReason: 'stop', usage },
            ];
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
    },
  });
}

const body = {
  messages: [
    {
      id: '1',
      role: 'user',
      parts: [{ type: 'text', text: 'stock for SKU-1001?' }],
    },
  ],
};

function appWith(handler: ReturnType<typeof createChatHandler>) {
  const app = express();
  app.use(express.json());
  app.post('/api/chat', handler);
  return app;
}

/** `turns` question/answer pairs with a tool result each, plus a new question. */
function conversation(turns: number): UIMessage[] {
  const history = Array.from({ length: turns }, (_, i): UIMessage[] => [
    { id: `u${i}`, role: 'user', parts: [{ type: 'text', text: `question ${i}` }] },
    {
      id: `a${i}`,
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        {
          type: 'dynamic-tool',
          toolName: 'get_stock',
          toolCallId: `call-${i}`,
          state: 'output-available',
          input: { sku: 'SKU-1001' },
          output: { structuredContent: { marker: `data-${i}` } },
        },
        { type: 'text', text: `answer ${i}` },
      ],
    },
  ]).flat();
  return [...history, { id: 'new', role: 'user', parts: [{ type: 'text', text: 'and now?' }] }];
}

describe('trimHistory', () => {
  it('leaves a short conversation untouched', () => {
    const messages = conversation(FULL_TURNS - 1);
    expect(trimHistory(messages)).toEqual(messages);
  });

  it('drops tool results from older turns but keeps their text', () => {
    const messages = conversation(5);
    const trimmed = trimHistory(messages);
    expect(trimmed).toHaveLength(messages.length);
    expect(trimmed[1].parts).toEqual([{ type: 'text', text: 'answer 0' }]);
    const sent = JSON.stringify(trimmed);
    expect(sent).not.toContain('data-2');
    expect(sent).toContain('data-3');
    expect(sent).toContain('data-4');
  });

  it('caps the length, starting at a question and ending at the new one', () => {
    const trimmed = trimHistory(conversation(60));
    expect(trimmed.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
    expect(trimmed[0].role).toBe('user');
    expect(trimmed.at(-1)?.id).toBe('new');
  });

  it('removes older replies that had no text', () => {
    const messages = conversation(4);
    messages[1].parts = messages[1].parts.filter((p) => p.type !== 'text');
    expect(trimHistory(messages).map((m) => m.id)).not.toContain('a0');
  });
});

describe('POST /api/chat (MCP client)', () => {
  it('answers a very long conversation, sending the model only the trimmed history', async () => {
    const model = scriptedModel();
    const client = await fakeMcpClient();
    await request(appWith(createChatHandler({ model, connect: async () => client })))
      .post('/api/chat')
      .send({ messages: conversation(40) })
      .expect(200);
    const prompt = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(prompt).toContain('and now?');
    expect(prompt).toContain('data-39');
    expect(prompt).not.toContain('data-37');
    expect(prompt).not.toContain('question 0');
  });

  it('aborts the model call when the client disconnects', async () => {
    let started!: (signal?: AbortSignal) => void;
    const modelCall = new Promise<AbortSignal | undefined>((resolve) => (started = resolve));
    const model = new MockLanguageModelV2({
      doStream: async ({ abortSignal }) => {
        started(abortSignal);
        // Never finishes on its own; like a provider's fetch body, it errors on abort.
        const stream = new ReadableStream({
          start: (c) => abortSignal?.addEventListener('abort', () => c.error(abortSignal.reason)),
        });
        return { stream };
      },
    });
    const client = await fakeMcpClient();
    const closed = new Promise<void>((resolve) => {
      const close = client.close.bind(client);
      client.close = async () => {
        await close();
        resolve();
      };
    });
    const server = appWith(createChatHandler({ model, connect: async () => client })).listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const browser = new AbortController();
      const pending = fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: browser.signal,
      })
        .then((r) => r.text())
        .catch(() => {});
      const signal = await modelCall;
      expect(signal?.aborted).toBe(false);
      browser.abort();
      await Promise.all([pending, closed]);
      expect(signal?.aborted).toBe(true);
    } finally {
      server.close();
    }
  });

  it('calls the MCP tool, streams structuredContent to the UI, and gives the model only the summary', async () => {
    const model = scriptedModel();
    const client = await fakeMcpClient();
    const closeSpy = jest.spyOn(client, 'close');
    const res = await request(appWith(createChatHandler({ model, connect: async () => client })))
      .post('/api/chat')
      .send(body)
      .expect(200);

    expect(res.text).toContain('"toolName":"get_stock"');
    expect(res.text).toContain('"type":"tool-output-available"');
    expect(res.text).toContain('"structuredContent"'); // full data reaches the UI
    expect(res.text).toContain('Hammer is low.');

    // 2nd model call = prompt containing the tool result: summary text, no JSON payload.
    const prompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(prompt).toContain('Hammer (SKU-1001): 4 on hand.');
    expect(prompt).not.toContain('reorderThreshold');
    await new Promise((r) => setTimeout(r, 20));
    expect(closeSpy).toHaveBeenCalled();
  });

  it('returns 503 mcp_unavailable when the MCP server cannot be reached', async () => {
    const model = scriptedModel();
    const res = await request(
      appWith(
        createChatHandler({
          model,
          connect: async () => {
            throw new McpUnavailableError('down');
          },
        })
      )
    )
      .post('/api/chat')
      .send(body)
      .expect(503);
    expect(res.body.error).toBe('mcp_unavailable');
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it('reports a model failure as a stream error without leaking details', async () => {
    const model = new MockLanguageModelV2({
      doStream: async () => {
        throw new Error('groq exploded: secret-detail');
      },
    });
    const client = await fakeMcpClient();
    const res = await request(appWith(createChatHandler({ model, connect: async () => client })))
      .post('/api/chat')
      .send(body)
      .expect(200);
    expect(res.text).toContain('"type":"error"');
    expect(res.text).toContain('assistant failed to respond');
    expect(res.text).not.toContain('secret-detail');
  });
});
