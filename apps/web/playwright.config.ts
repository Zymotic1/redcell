import { defineConfig, devices } from '@playwright/test';

/**
 * Browser E2E — verifies the console UX actually works (forms submit, navigation,
 * gateway/Supabase round-trips, the trust badge logic). Assumes the gateway (:8787)
 * and web dev server (:3000) are already running (started by the verification run).
 */
export default defineConfig({
  testDir: './e2e',
  // Purge the real rows the live E2E flow creates so they never pollute the operator's org.
  globalTeardown: './e2e/global-teardown.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    ignoreHTTPSErrors: true,
    headless: true,
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
