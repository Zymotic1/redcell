import { test, expect } from '@playwright/test';

/** Minimal dispatch against the existing dispatch-ready "MCP Smoke" engagement, to validate the
 * mcp__ naming fix live. Playwright only operates the UX; PentAGI performs the test. Leaves it live. */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';

test('dispatch a fresh run on the MCP Smoke engagement', async ({ page }) => {
  test.setTimeout(4 * 60_000);
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible({ timeout: 20_000 });

  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(/MCP Smoke/i).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('link', { name: /^runs$/i }).click();
  const form = page.locator('form', { hasText: /dispatch governed run/i });
  await form.getByRole('button', { name: /web app exploitation/i }).click();
  const runLink = page.getByRole('link', { name: /web-application penetration test|full web-application/i });
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) {
    await form.getByRole('button', { name: /dispatch governed run/i }).click();
    const ok = await runLink.first().waitFor({ state: 'visible', timeout: 12_000 }).then(() => true).catch(() => false);
    if (ok) { await runLink.first().click(); opened = true; } else await page.waitForTimeout(3000);
  }
  expect(opened, 'run dispatched').toBe(true);
  console.log('DISPATCHED a fresh web-app run on MCP Smoke — left live.');
});
