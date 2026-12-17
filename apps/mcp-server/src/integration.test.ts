import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Pool } from 'pg';
import { toolOutputSchemas, type ToolName, type ToolOutputs } from 'wms-contracts';
import { createServer } from './server.js';

// Runs every tool against a real, seeded Postgres while connected as the
// read-only role. Skipped unless WMS_IT_DATABASE_URL is set; CI sets it after
// applying schema.sql + readonly-role.sql and running the seed script, e.g.
//   WMS_IT_DATABASE_URL=postgres://wms_mcp_ro:pw@localhost:5432/postgres
const url = process.env.WMS_IT_DATABASE_URL;
const describeIfDb = url ? describe : describe.skip;

describeIfDb('mcp server against seeded Postgres (read-only role)', () => {
  let pool: Pool;
  let client: Client;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, statement_timeout: 5000 });
    client = new Client({ name: 'it', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createServer(pool).connect(a), client.connect(b)]);
  });

  afterAll(async () => {
    await client?.close();
    await pool?.end();
  });

  async function call<K extends ToolName>(
    name: K,
    args: Record<string, unknown>
  ): Promise<ToolOutputs[K]> {
    const res = await client.callTool({ name, arguments: args });
    expect(res.isError).toBeFalsy();
    const parsed = toolOutputSchemas[name].safeParse(res.structuredContent);
    expect(parsed.success).toBe(true);
    return parsed.data as ToolOutputs[K];
  }

  it('get_all_stock returns the seeded catalog sorted by quantity', async () => {
    const { items } = await call('get_all_stock', {});
    expect(items.length).toBeGreaterThanOrEqual(20);
    const quantities = items.map((i) => i.quantityOnHand);
    expect(quantities).toEqual([...quantities].sort((a, b) => b - a));
  });

  it('get_stock finds a seeded SKU and reports an unknown one', async () => {
    const found = await call('get_stock', { sku: 'SKU-1001' });
    expect(found.found).toBe(true);
    expect(found.product?.sku).toBe('SKU-1001');
    expect((await call('get_stock', { sku: 'SKU-0000' })).found).toBe(false);
  });

  it('get_low_stock_items only returns items at or below threshold', async () => {
    const { items } = await call('get_low_stock_items', {});
    for (const item of items)
      expect(item.quantityOnHand).toBeLessThanOrEqual(item.reorderThreshold);
    const { items: all } = await call('get_low_stock_items', {
      thresholdOverride: 100000,
    });
    expect(all.length).toBeGreaterThanOrEqual(items.length);
  });

  it('get_top_selling_products ranks by units sold', async () => {
    const { items } = await call('get_top_selling_products', {
      n: 5,
      periodDays: 90,
    });
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(5);
    const units = items.map((i) => i.unitsSold);
    expect(units).toEqual([...units].sort((a, b) => b - a));
  });

  it("get_stock_history ends at today's quantity", async () => {
    const history = await call('get_stock_history', {
      sku: 'SKU-1001',
      days: 30,
    });
    expect(history.found).toBe(true);
    expect(history.points).toHaveLength(30);
    expect(history.points.at(-1)?.estimatedQuantity).toBe(history.currentQuantity);
  });

  it('serves the catalog resource', async () => {
    const res = await client.readResource({ uri: 'wms://catalog' });
    const catalog = JSON.parse((res.contents[0] as { text: string }).text);
    expect(catalog.categories.map((c: { name: string }) => c.name).sort()).toEqual([
      'Electronics',
      'Office',
      'Packaging',
      'Safety',
      'Tools',
    ]);
  });

  it('the MCP role cannot write', async () => {
    await expect(pool.query('DELETE FROM order_items')).rejects.toThrow(
      /read-only|permission denied/
    );
  });
});
