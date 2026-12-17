import { expect, test, type Page } from '@playwright/test';

import { mockBackend } from './mock-backend';

async function openCopilot(page: Page, locale = 'en') {
  await page.goto(`/${locale}`);
  // Below lg the copilot is a separate tab.
  const tab = page.getByRole('navigation').getByRole('button', { name: /Copilot/ });
  if (await tab.isVisible()) await tab.click();
}

async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: /Ask the copilot|Pregúntale/ }).fill(text);
  await page.getByRole('button', { name: /Send message|Enviar/ }).click();
}

test('a low-stock question renders a live table, not transcribed text', async ({ page }) => {
  const questions = await mockBackend(page);
  await openCopilot(page);

  await page.getByRole('button', { name: 'Which items are low on stock?' }).click();

  const table = page.getByRole('region', { name: 'Below reorder threshold' });
  await expect(table).toBeVisible();
  const rows = table.getByRole('row');
  await expect(rows).toHaveCount(3); // header + 2
  await expect(rows.nth(1)).toContainText('Hard Hat');
  await expect(rows.nth(1)).toContainText('Out');
  await expect(page.getByText('Two products need restocking;')).toBeVisible();
  expect(questions).toEqual(['Which items are low on stock?']);
});

test('clicking a bar asks a follow-up and draws the trend chart', async ({ page }) => {
  const questions = await mockBackend(page);
  await openCopilot(page);

  await ask(page, 'What are the top 5 best sellers?');
  const chart = page.getByRole('region', { name: 'Top sellers' });
  await expect(chart.getByRole('img', { name: /Bar chart: top 3 products/ })).toBeVisible();

  await chart.getByRole('button', { name: /^Cordless Drill/ }).click();

  await expect(page.getByRole('region', { name: 'Stock trend' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: /estimated daily stock level for SKU-1001/ })
  ).toBeVisible();
  await expect(page.getByText('Estimated', { exact: true })).toBeVisible();
  expect(questions[1]).toBe('Show the stock trend for SKU-1001 over the last 30 days');
});

test('the trend chart tooltip follows the keyboard', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page);
  await ask(page, 'Show the stock trend for SKU-1001');

  const chart = page.getByRole('img', { name: /estimated daily stock level/ });
  await chart.focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('status').filter({ hasText: 'Est. level' })).toContainText(
    'Est. level: 4'
  );
});

test('the full inventory table sorts and filters inside the chat', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page);
  await ask(page, 'Show me the full inventory');

  const region = page.getByRole('region', { name: 'Inventory' });
  await region.getByRole('searchbox').fill('scanner');
  await expect(region.getByRole('row')).toHaveCount(2);
  await expect(region.getByRole('row').nth(1)).toContainText('Barcode Scanner');
});

test('data that breaks the contract is refused, not painted', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page);
  await ask(page, 'broken contract please');

  await expect(page.getByRole('alert').filter({ hasText: 'unexpected format' })).toBeVisible();
  const region = page.getByRole('region', { name: 'Below reorder threshold' });
  await expect(region.getByRole('table')).toHaveCount(0);
});

test('a new conversation clears the chat and the history sent to the model', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page);
  const newConversation = page.getByRole('button', { name: 'New conversation' });
  await expect(newConversation).toHaveCount(0);

  await ask(page, 'Show me the full inventory');
  await expect(page.getByRole('region', { name: 'Inventory' })).toBeVisible();
  await newConversation.click();

  await expect(page.getByRole('region', { name: 'Inventory' })).toHaveCount(0);
  await expect(newConversation).toHaveCount(0);
  const suggestion = page.getByRole('button', { name: 'Which items are low on stock?' });
  const request = page.waitForRequest(
    (r) => r.url().endsWith('/api/chat') && r.method() === 'POST'
  );
  await suggestion.click();
  expect((await request).postDataJSON().messages).toHaveLength(1);
  await expect(page.getByRole('region', { name: 'Below reorder threshold' })).toBeVisible();
});

test('components are translated', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page, 'es');
  await ask(page, '¿Qué productos están bajo el umbral?');

  await expect(page.getByRole('region', { name: 'Bajo el umbral de reposición' })).toBeVisible();
  await expect(page.getByText('Agotado', { exact: true })).toBeVisible();
});

test('generated components fit the panel without horizontal page scroll', async ({ page }) => {
  await mockBackend(page);
  await openCopilot(page);
  await ask(page, 'What are the top 5 best sellers?');
  await expect(page.getByRole('img', { name: /Bar chart/ })).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
