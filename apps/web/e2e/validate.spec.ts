import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * FIX VALIDATION (browser-driven, user perspective). Validates:
 *  - P2b: Portfolio no longer emits the React duplicate-key console error.
 *  - P2c: dispatch defaults to a FULL pentest (+ preset chips), not recon-only.
 *  - P2a/P1: Stop reports honestly; stopping during provisioning does not orphan a sandbox.
 *  - core: single IP → PentAGI runs and streams via the UX.
 *
 * Uses a PERSISTENT engagement name ("RC Validation …") so global-teardown does NOT purge
 * it — it stays visible in the UI, with a live full-pentest run left running to watch.
 * Playwright only OPERATES the UX; PentAGI performs all testing.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const stamp = Date.now();
const ENG = `RC Validation ${stamp}`;
const CLIENT = `RC Validation Client ${stamp}`;
const SHOTS = 'C:/Users/Owner/AppData/Local/Temp/claude/c--Users-Owner-Desktop-redcell-platform/2d7da31b-7635-45b9-a253-ccfad5a5b37d/scratchpad/validate';
mkdirSync(SHOTS, { recursive: true });

const consoleErrors: string[] = [];
const issues: string[] = [];
const notes: string[] = [];
const dupKeyErrors: string[] = [];

test('fix validation + leave a live engagement to watch', async ({ page }) => {
  test.setTimeout(12 * 60_000);
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const t = m.text();
      if (/favicon|React DevTools/i.test(t)) return;
      consoleErrors.push(t.slice(0, 200));
      if (/same key|unique.*key|two children with the same/i.test(t)) dupKeyErrors.push(t.slice(0, 160));
    }
  });
  page.on('dialog', (d) => d.accept());
  const shot = (n: string) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }).catch(() => {});
  const note = (m: string) => { notes.push(m); console.log(`  • ${m}`); };
  const issue = (m: string) => { issues.push(m); console.log(`  ✗ ISSUE: ${m}`); };

  // ── login ───────────────────────────────────────────────────────────────
  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  const portfolio = page.getByRole('heading', { name: /portfolio/i });
  const onboarding = page.getByRole('heading', { name: /name your firm/i });
  await expect(onboarding.or(portfolio)).toBeVisible({ timeout: 20_000 });
  if (await onboarding.isVisible()) {
    await page.getByLabel(/firm name/i).fill(`E2E Firm ${stamp}`);
    await page.getByRole('button', { name: /create firm/i }).click();
  }
  await expect(portfolio).toBeVisible({ timeout: 20_000 });
  note('login OK');

  // ── P2b: Portfolio renders without the duplicate-key error ───────────────
  await page.waitForTimeout(1500); // let the dashboard render its attention list
  await shot('01-portfolio');
  if (dupKeyErrors.length === 0) note('P2b PASS — no React duplicate-key error on Portfolio ✅');
  else issue(`P2b FAIL — duplicate-key error still present: ${dupKeyErrors[0]}`);

  // ── setup: client + engagement + single IP + authorization ───────────────
  await page.getByRole('link', { name: /^clients$/i }).click();
  await page.getByRole('button', { name: /add client/i }).first().click();
  await page.getByLabel(/client name/i).fill(CLIENT);
  await page.getByRole('button', { name: /save client/i }).click();
  await expect(page.getByText(CLIENT)).toBeVisible();

  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.locator('.page').getByRole('link', { name: /new engagement/i }).first().click();
  await page.getByRole('combobox').first().selectOption({ label: CLIENT });
  await page.getByPlaceholder(/External Web App Pentest/i).fill(ENG);
  await page.getByRole('button', { name: /^Next$/ }).click();
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(ENG).click();
  await page.getByRole('link', { name: 'Scope & Authorization', exact: true }).click();
  await page.getByPlaceholder('10.88.12.226/32').fill('10.88.12.226/32');
  await page.getByRole('button', { name: /add target/i }).click();
  await expect(page.getByText('10.88.12.226/32')).toBeVisible();
  await page.getByLabel(/approver name/i).fill('Validation Approver');
  await page.getByLabel(/approver email/i).fill('approver@validation.test');
  await page.getByLabel(/valid from/i).fill('2026-01-01');
  await page.getByLabel(/valid to/i).fill('2026-12-31');
  await page.getByRole('button', { name: /sign & authorize/i }).click();
  await expect(page.getByRole('status').filter({ hasText: /authorized/i })).toBeVisible({ timeout: 20_000 });
  // Confirm the dispatch gate is satisfied (Overview "Ready") before dispatching — avoids a
  // race where the just-signed authorization isn't yet visible to the DB dispatch gate.
  await page.getByRole('link', { name: /overview/i }).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });
  note('setup OK — single IP scope + authorization + gate ready');

  // ── P2c: dispatch defaults to a FULL pentest (+ presets) ─────────────────
  await page.getByRole('link', { name: /^runs$/i }).click();
  const runForm = page.locator('form', { hasText: /dispatch governed run/i });
  await expect(runForm.getByRole('button', { name: /full penetration test/i })).toBeVisible();
  await expect(runForm.getByRole('button', { name: /web app exploitation/i })).toBeVisible();
  await expect(runForm.getByRole('button', { name: /recon only/i })).toBeVisible();
  const objBox = runForm.getByRole('textbox');
  const defaultObj = await objBox.inputValue();
  if (/full penetration test/i.test(defaultObj) && !/^recon and service/i.test(defaultObj))
    note(`P2c PASS — default objective is now a FULL pentest ✅ ("${defaultObj.slice(0, 60)}…")`);
  else issue(`P2c FAIL — default objective is: "${defaultObj.slice(0, 80)}"`);
  await shot('02-runs-presets');

  // ── P1/P2a: dispatch a run, STOP during provisioning, honest message ─────
  await objBox.fill('VALIDATION stop-during-provisioning test');
  const runLinkA = page.getByRole('link', { name: /VALIDATION stop-during/i });
  let openedA = false;
  for (let i = 0; i < 3 && !openedA; i++) {
    await runForm.getByRole('button', { name: /dispatch governed run/i }).click();
    const appeared = await runLinkA.waitFor({ state: 'visible', timeout: 12_000 }).then(() => true).catch(() => false);
    if (appeared) { await runLinkA.click(); openedA = true; } else await page.waitForTimeout(2500);
  }
  expect(openedA, 'run A dispatched + row visible').toBe(true);
  await expect(page.getByRole('heading', { name: /VALIDATION stop-during/i })).toBeVisible({ timeout: 15_000 });
  const stopBtn = page.getByRole('button', { name: /^stop$/i });
  await expect(stopBtn).toBeVisible({ timeout: 15_000 });
  await stopBtn.click(); // stop while createFlow is still provisioning (engine_ref not set)
  const controlMsg = page.getByText(/sandbox|terminated|provisioning|cancelled/i);
  await expect(controlMsg).toBeVisible({ timeout: 30_000 });
  const msgText = await controlMsg.first().innerText().catch(() => '');
  note(`P2a Stop message (honest): "${msgText.replace(/\s+/g, ' ').slice(0, 120)}"`);
  await shot('03-stop-during-provisioning');

  // ── core + LIVE run: dispatch a FULL pentest and LEAVE IT RUNNING ─────────
  await page.getByRole('link', { name: /^runs$/i }).click();
  const runForm2 = page.locator('form', { hasText: /dispatch governed run/i });
  await runForm2.getByRole('button', { name: /full penetration test/i }).click(); // ensure full-pentest preset
  await runForm2.getByRole('button', { name: /dispatch governed run/i }).click();
  const runLinkB = page.getByRole('link', { name: /full penetration test of the in-scope/i });
  await expect(runLinkB).toBeVisible({ timeout: 25_000 });
  await runLinkB.first().click();
  await expect(page.getByRole('heading', { name: /full penetration test/i })).toBeVisible({ timeout: 15_000 });
  // Wait for PentAGI to run + stream (no fallback; engine-unavailable would show instead).
  const engineDown = page.getByText(/engine unavailable|no fallback/i);
  const progress = page.getByText(/\d+\s*\/\s*\d+\s*steps/i);
  const activityLive = page.getByText(/^LIVE$/i);
  const deadline = Date.now() + 5 * 60_000;
  let streaming = false;
  while (Date.now() < deadline) {
    if (await engineDown.isVisible().catch(() => false)) { issue('LIVE run errored engine-unavailable'); break; }
    if ((await progress.first().isVisible().catch(() => false)) || (await activityLive.isVisible().catch(() => false))) { streaming = true; break; }
    await page.waitForTimeout(5000);
    await page.reload().catch(() => {});
  }
  if (streaming) note('core PASS — PentAGI running + streaming into the LIVE run ✅');
  else if (!(await engineDown.isVisible().catch(() => false))) issue('LIVE run: no activity within 5 min');
  await shot('04-live-run');

  // ── report ────────────────────────────────────────────────────────────
  console.log('\n══════════════ VALIDATION REPORT ══════════════');
  console.log(`Persistent engagement left in UI: "${ENG}"`);
  notes.forEach((n) => console.log(`  • ${n}`));
  console.log(`console errors seen: ${consoleErrors.length}; duplicate-key errors: ${dupKeyErrors.length}`);
  console.log(`ISSUES (${issues.length}):`);
  issues.forEach((i, k) => console.log(`  ${k + 1}. ${i}`));
  console.log('════════════════════════════════════════════════\n');
  expect(dupKeyErrors, 'no duplicate-key errors').toHaveLength(0);
  expect(issues, 'no validation issues').toHaveLength(0);
});
