import { test, expect } from '@playwright/test';

/**
 * Start a fresh CLEAN full-pentest assessment via the UX, on the local-model + browser-recon stack.
 * Creates a new client + engagement, scopes the Juice Shop URL (so RedCell browser-recon maps the
 * SPA and seeds PentAGI), signs authorization, dispatches the FULL PENETRATION TEST preset, and
 * leaves it running. Playwright only operates the UX; PentAGI performs the test.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const URL_TARGET = 'http://10.88.12.226:3000';
const stamp = Date.now();
const CLIENT = `Clean Run Client ${stamp}`;
const ENG = `Clean Assessment ${stamp}`;
const SHOTS = 'C:/Users/Owner/AppData/Local/Temp/claude/c--Users-Owner-Desktop-redcell-platform/2d7da31b-7635-45b9-a253-ccfad5a5b37d/scratchpad/clean-run';
import { mkdirSync } from 'node:fs';
mkdirSync(SHOTS, { recursive: true });

test('start clean full-pentest assessment', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  page.on('dialog', (d) => d.accept());
  const log = (m: string) => console.log(`  • ${new Date().toISOString().slice(11, 19)} ${m}`);

  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible({ timeout: 20_000 });
  log('login OK');

  await page.getByRole('link', { name: /^clients$/i }).click();
  await page.getByRole('button', { name: /add client/i }).first().click();
  await page.getByLabel(/client name/i).fill(CLIENT);
  await page.getByRole('button', { name: /save client/i }).click();
  await expect(page.getByText(CLIENT)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.locator('.page').getByRole('link', { name: /new engagement/i }).first().click();
  await page.getByRole('combobox').first().selectOption({ label: CLIENT });
  await page.getByPlaceholder(/External Web App Pentest/i).fill(ENG);
  await page.getByRole('button', { name: /^Next$/ }).click();
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(ENG).click();
  log('engagement created');

  await page.getByRole('link', { name: 'Scope & Authorization', exact: true }).click();
  await page.getByPlaceholder('10.88.12.226/32').fill(URL_TARGET);
  await page.getByRole('button', { name: /add target/i }).click();
  await page.waitForTimeout(1500);
  await page.getByLabel(/approver name/i).fill('Clean Run');
  await page.getByLabel(/approver email/i).fill('clean@run.test');
  await page.getByLabel(/valid from/i).fill('2026-01-01');
  await page.getByLabel(/valid to/i).fill('2026-12-31');
  await page.getByRole('button', { name: /sign & authorize/i }).click();
  await expect(page.getByRole('status').filter({ hasText: /authorized/i })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: /overview/i }).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });
  log('scope (Juice Shop URL) + authorization ready');

  // Dispatch the FULL PENETRATION TEST preset (the default).
  await page.getByRole('link', { name: /^runs$/i }).click();
  const form = page.locator('form', { hasText: /dispatch governed run/i });
  await form.getByRole('button', { name: /full penetration test/i }).click();
  const runLink = page.getByRole('link', { name: /full penetration test of the in-scope/i });
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) {
    await form.getByRole('button', { name: /dispatch governed run/i }).click();
    const ok = await runLink.first().waitFor({ state: 'visible', timeout: 12_000 }).then(() => true).catch(() => false);
    if (ok) { await runLink.first().click(); opened = true; } else await page.waitForTimeout(3000);
  }
  expect(opened, 'clean run dispatched').toBe(true);
  log('CLEAN full-pentest run dispatched');

  // Confirm it goes live (browser-recon + PentAGI on local); leave it running.
  const deadline = Date.now() + 3 * 60_000;
  let live = false;
  while (Date.now() < deadline) {
    const pill = (await page.locator('.rc-pill').first().innerText().catch(() => '')).toLowerCase();
    if (/running|awaiting/.test(pill)) { live = true; break; }
    await page.waitForTimeout(5000);
    await page.reload().catch(() => {});
  }
  await page.screenshot({ path: `${SHOTS}/clean-run.png`, fullPage: true }).catch(() => {});
  log(live ? 'run is LIVE — left running for the operator ✅' : 'dispatched; provisioning');
  expect(live).toBe(true);
});
