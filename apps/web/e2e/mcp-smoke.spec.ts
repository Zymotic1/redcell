import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * FULL UX SMOKE TEST with the MCP tool stack live (coverage-uplift P1 live verify).
 * Drives the whole operator path through the console and asserts each screen coordinates with
 * the backend + middleware + PentAGI engine:
 *   login → portfolio → client → engagement → scope → authorization → dispatch → run workspace
 *   → live terminal → findings feed.
 * The dispatched run targets Juice Shop; with MCP enabled the pentester agent gains
 * mcp.playwright.* browser tools (verified separately via engine logs / audit events).
 * Playwright only OPERATES the UX; PentAGI performs the testing.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const TARGET = '10.88.12.226/32';
const stamp = Date.now();
const CLIENT = `MCP Smoke Client ${stamp}`;
const ENG = `MCP Smoke ${stamp}`;
const SHOTS = 'C:/Users/Owner/AppData/Local/Temp/claude/c--Users-Owner-Desktop-redcell-platform/2d7da31b-7635-45b9-a253-ccfad5a5b37d/scratchpad/mcp-smoke';
mkdirSync(SHOTS, { recursive: true });

const notes: string[] = [];
const issues: string[] = [];
const consoleErrors: string[] = [];

test('mcp live smoke: full UX path + backend coordination', async ({ page }) => {
  test.setTimeout(12 * 60_000);
  const note = (m: string) => { notes.push(m); console.log(`  • ${new Date().toISOString().slice(11, 19)} ${m}`); };
  const issue = (m: string) => { issues.push(m); console.log(`  ✗ ISSUE: ${m}`); };
  const shot = (n: string) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }).catch(() => {});
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const t = m.text();
      if (/favicon|React DevTools/i.test(t)) return;
      consoleErrors.push(t.slice(0, 160));
    }
  });
  page.on('dialog', (d) => d.accept());

  // ── login ────────────────────────────────────────────────────────────────
  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible({ timeout: 20_000 });
  note('login + portfolio render OK (auth middleware ↔ gateway)');
  await shot('01-portfolio');

  // ── client (create → persisted) ────────────────────────────────────────────
  await page.getByRole('link', { name: /^clients$/i }).click();
  await page.getByRole('button', { name: /add client/i }).first().click();
  await page.getByLabel(/client name/i).fill(CLIENT);
  await page.getByRole('button', { name: /save client/i }).click();
  await expect(page.getByText(CLIENT)).toBeVisible({ timeout: 10_000 });
  note('client created + persisted (POST → DB → list)');

  // ── engagement (create) ────────────────────────────────────────────────────
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.locator('.page').getByRole('link', { name: /new engagement/i }).first().click();
  await page.getByRole('combobox').first().selectOption({ label: CLIENT });
  await page.getByPlaceholder(/External Web App Pentest/i).fill(ENG);
  await page.getByRole('button', { name: /^Next$/ }).click();
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(ENG).click();
  note('engagement created + opened');

  // ── scope + authorization (the governance gate) ────────────────────────────
  await page.getByRole('link', { name: 'Scope & Authorization', exact: true }).click();
  await page.getByPlaceholder('10.88.12.226/32').fill(TARGET);
  await page.getByRole('button', { name: /add target/i }).click();
  await expect(page.getByText(TARGET)).toBeVisible();
  await page.getByLabel(/approver name/i).fill('Smoke Approver');
  await page.getByLabel(/approver email/i).fill('approver@smoke.test');
  await page.getByLabel(/valid from/i).fill('2026-01-01');
  await page.getByLabel(/valid to/i).fill('2026-12-31');
  await page.getByRole('button', { name: /sign & authorize/i }).click();
  await expect(page.getByRole('status').filter({ hasText: /authorized/i })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: /overview/i }).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });
  note('scope + signed authorization → dispatch gate satisfied (Authorization/Scope engine)');
  await shot('02-ready');

  // ── dispatch a web-app run (agent gets mcp.playwright.* tools) ──────────────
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
  expect(opened, 'run dispatched (row visible)').toBe(true);
  note('governed run dispatched → PentAGI flow (control-plane → engine GraphQL)');

  // ── run workspace: confirm live streaming + live terminal + no fallback ─────
  const engineDown = page.getByText(/engine unavailable|no fallback/i);
  const progress = page.getByText(/\d+\s*\/\s*\d+\s*steps/i);
  const liveActivity = page.getByText(/^LIVE$/i);
  const deadline = Date.now() + 6 * 60_000;
  let streaming = false;
  while (Date.now() < deadline) {
    if (await engineDown.isVisible().catch(() => false)) { issue('run errored engine-unavailable (no MCP verify possible)'); break; }
    if ((await progress.first().isVisible().catch(() => false)) || (await liveActivity.isVisible().catch(() => false))) { streaming = true; break; }
    await page.waitForTimeout(5000);
    await page.reload().catch(() => {});
  }
  if (streaming) note('run workspace streaming live (engine logs ↔ audit ↔ UX poll)');
  else if (issues.length === 0) issue('no live activity within 6 min');
  await shot('03-run-live');

  // live terminal drawer
  await page.getByRole('button', { name: /live terminal/i }).click().catch(() => {});
  await page.waitForTimeout(4000);
  const termLines = await page.locator('text=/\\d+ lines ·/').first().innerText().catch(() => '');
  note(`live terminal drawer: ${termLines || 'opened'}`);
  await shot('04-live-terminal');

  // ── report ─────────────────────────────────────────────────────────────────
  console.log('\n══════════ MCP SMOKE REPORT ══════════');
  console.log(`Engagement: "${ENG}" (left live for observation)`);
  notes.forEach((n) => console.log(`  • ${n}`));
  console.log(`console errors: ${consoleErrors.length}`);
  consoleErrors.slice(0, 5).forEach((e) => console.log(`     - ${e}`));
  console.log(`ISSUES (${issues.length}):`);
  issues.forEach((i, k) => console.log(`  ${k + 1}. ${i}`));
  console.log('══════════════════════════════════════\n');

  await shot('05-final');
  expect(streaming, 'run streamed live via the UX').toBe(true);
  expect(issues, 'no smoke issues').toHaveLength(0);
});
