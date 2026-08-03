import { test, expect, type Page } from '@playwright/test';

/**
 * Core UX flow against the live stack: landing → login → (onboard) → dashboard →
 * client → engagement → scope → sign authorization (trust badge flips) → tabs render
 * → settings panels. Verifies real forms, navigation, gateway + Supabase round-trips.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const stamp = Date.now();

async function login(page: Page) {
  await page.goto('/');
  // Landing renders with brand + login affordance.
  await expect(page.getByText('RedCell').first()).toBeVisible();
  await page.getByRole('link', { name: /log in/i }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  // Wait for whichever screen actually renders (client-side guard may redirect to
  // onboarding a beat after leaving /login).
  const onboarding = page.getByRole('heading', { name: /name your firm/i });
  const portfolio = page.getByRole('heading', { name: /portfolio/i });
  await expect(onboarding.or(portfolio)).toBeVisible({ timeout: 20_000 });
  if (await onboarding.isVisible()) {
    await page.getByLabel(/firm name/i).fill(`E2E Firm ${stamp}`);
    await page.getByRole('button', { name: /create firm/i }).click();
    await expect(portfolio).toBeVisible({ timeout: 20_000 });
  }
}

test('landing + auth + engagement + scope + authorization + settings', async ({ page }) => {
  await login(page);

  // Dashboard shell.
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /engagements/i })).toBeVisible();

  // Create a client.
  await page.getByRole('link', { name: /^clients$/i }).click();
  await expect(page.getByRole('heading', { name: /clients/i })).toBeVisible();
  await page.getByRole('button', { name: /add client/i }).first().click();
  const clientName = `E2E Client ${stamp}`;
  await page.getByLabel(/client name/i).fill(clientName);
  await page.getByRole('button', { name: /save client/i }).click();
  await expect(page.getByText(clientName)).toBeVisible();

  // Create an engagement via the New-Engagement wizard (step 1 creates the draft).
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.locator('.page').getByRole('link', { name: /new engagement/i }).first().click();
  await expect(page.getByRole('heading', { name: /new engagement/i })).toBeVisible();
  const engName = `E2E Engagement ${stamp}`;
  await page.getByRole('combobox').first().selectOption({ label: clientName });
  await page.getByPlaceholder(/External Web App Pentest/i).fill(engName);
  await page.getByRole('button', { name: /^Next$/ }).click();
  // Step 1 persists the engagement; open it from the list to continue configuring.
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(engName).click();

  // Engagement overview → not ready (no scope/auth yet).
  await expect(page.getByText(/not ready to dispatch/i)).toBeVisible();

  // Scope & Authorization (the sub-nav tab, not the overview CTA).
  await page.getByRole('link', { name: 'Scope & Authorization', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^scope$/i })).toBeVisible();
  // Network discovery panel renders (scan a range → select hosts → add to scope).
  await expect(page.getByRole('heading', { name: /network discovery/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /discover hosts/i })).toBeVisible();
  // Add an in-scope target.
  await page.getByPlaceholder('10.88.12.226/32').fill('10.88.12.226/32');
  await page.getByRole('button', { name: /add target/i }).click();
  await expect(page.getByText('10.88.12.226/32')).toBeVisible();
  // Scope tester.
  await page.getByPlaceholder('http://10.88.12.226:3000').fill('http://10.88.12.226:3000');
  await expect(page.getByText('✓ in scope')).toBeVisible();

  // Sign the authorization (server-side signing via the gateway) → badge flips.
  await page.getByLabel(/approver name/i).fill('E2E Approver');
  await page.getByLabel(/approver email/i).fill('approver@e2e.test');
  await page.getByLabel(/valid from/i).fill('2026-01-01');
  await page.getByLabel(/valid to/i).fill('2026-12-31');
  await page.getByRole('button', { name: /sign & authorize/i }).click();
  await expect(page.getByRole('status').filter({ hasText: /authorized/i })).toBeVisible({
    timeout: 20_000,
  });

  // Tabs render.
  await page.getByRole('link', { name: /^runs$/i }).click();
  await expect(page.getByText(/dispatch governed run/i)).toBeVisible();
  await page.getByRole('link', { name: /^sessions$/i }).click();
  await expect(page.getByRole('button', { name: 'Open session' })).toBeVisible();
  await page.getByRole('link', { name: /^report$/i }).click();
  await expect(page.getByRole('heading', { name: /report studio/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /generate draft/i }).first()).toBeVisible();

  // Settings: LLM + compliance panels render (gateway-backed). Use the sidebar (Global
  // Settings) link — the engagement sub-nav now also has a "Settings" tab.
  await page.locator('.nav').getByRole('link', { name: /^settings$/i }).first().click();
  await expect(page.getByRole('heading', { name: /global settings/i })).toBeVisible();
  // Providers & Router (LLM) panel is the default.
  await expect(page.getByRole('heading', { name: /language model/i })).toBeVisible();
  // Agent Engines panel — the orchestration surface (admin garage, names engines on purpose).
  await page.getByRole('button', { name: /agent engines/i }).click();
  await expect(page.getByRole('heading', { name: /agent engines/i })).toBeVisible();
  await expect(page.getByText(/PentAGI/i).first()).toBeVisible();
  // Compliance Library panel (behind its nav item now).
  await page.getByRole('button', { name: /compliance library/i }).click();
  await expect(page.getByText(/PCI DSS/i).first()).toBeVisible();
});
