import { defineConfig, devices } from '@playwright/test';

import { E2E_BACKEND_URL } from './e2e/mock-backend';

const PORT = 3100;

// The web app talks to a fake backend host that every test intercepts
// (e2e/mock-backend.ts), so runs need no backend, MCP server, database or LLM.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Always the production build: under `next dev`, mobile-emulated clicks
    // intermittently hang after a few tests.
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { NEXT_PUBLIC_BACKEND_URL: E2E_BACKEND_URL },
  },
});
