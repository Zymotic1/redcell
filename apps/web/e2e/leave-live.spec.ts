import { test, expect } from '@playwright/test';

/**
 * Dispatch ONE live full-pentest run in the existing persistent "RC Validation"
 * engagement and LEAVE it running, so the operator has a live pentest to watch in the UI.
 * Playwright only operates the UX; PentAGI performs the test. Does not stop the run.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';

test('dispatch a live full-pentest run to watch', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  page.on('dialog', (d) => d.accept());

  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible({ timeout: 20_000 });

  // Open the persistent RC Validation engagement.
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(/RC Validation/i).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });

  // Runs → full-pentest preset → dispatch.
  await page.getByRole('link', { name: /^runs$/i }).click();
  const form = page.locator('form', { hasText: /dispatch governed run/i });
  await form.getByRole('button', { name: /full penetration test/i }).click();
  await form.getByRole('button', { name: /dispatch governed run/i }).click();
  const link = page.getByRole('link', { name: /full penetration test of the in-scope/i });
  await expect(link).toBeVisible({ timeout: 25_000 });
  await link.first().click();
  await expect(page.getByRole('heading', { name: /full penetration test/i })).toBeVisible({ timeout: 15_000 });

  // Confirm it's live (streaming) — then LEAVE it running for the operator.
  const progress = page.getByText(/\d+\s*\/\s*\d+\s*steps/i);
  const live = page.getByText(/^LIVE$/i);
  const deadline = Date.now() + 3 * 60_000;
  let streaming = false;
  while (Date.now() < deadline) {
    if ((await progress.first().isVisible().catch(() => false)) || (await live.isVisible().catch(() => false))) {
      streaming = true;
      break;
    }
    await page.waitForTimeout(5000);
    await page.reload().catch(() => {});
  }
  console.log(streaming ? 'LIVE run streaming — left running for the operator ✅' : 'dispatched; still provisioning');
  expect(streaming).toBe(true);
});
