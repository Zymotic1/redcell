import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * END-TO-END VALIDATION of two fixes, acting as the operator:
 *   FIX B — findings surface INCREMENTALLY (while the run is still active), not only at end.
 *   FIX A — the HITL approval prompt fires (structured ask); we APPROVE every gate.
 * Reuses the existing dispatch-ready "RC Validation" engagement (avoids the fresh-auth
 * gate-visibility race). Playwright only operates the UX; PentAGI performs all testing.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const SHOTS = 'C:/Users/Owner/AppData/Local/Temp/claude/c--Users-Owner-Desktop-redcell-platform/2d7da31b-7635-45b9-a253-ccfad5a5b37d/scratchpad/e2e';
mkdirSync(SHOTS, { recursive: true });
const log = (m: string) => console.log(`  • ${new Date().toISOString().slice(11, 19)} ${m}`);

async function findingsCount(page: Page): Promise<number> {
  const t = await page.getByText(/Findings \(\d+\)/).first().innerText().catch(() => 'Findings (0)');
  const m = /Findings \((\d+)\)/.exec(t);
  return m ? Number(m[1]) : 0;
}

test('e2e: incremental findings + approve every HITL gate', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  page.on('dialog', (d) => d.accept());

  // login
  await page.goto('/');
  await page.getByRole('link', { name: /log in/i }).first().click();
  await page.getByLabel(/work email/i).fill(EMAIL);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /^log in$/i }).click();
  await expect(page.getByRole('heading', { name: /portfolio/i })).toBeVisible({ timeout: 20_000 });
  log('login OK');

  // open the EXISTING dispatch-ready RC Validation engagement (auth already settled)
  await page.getByRole('link', { name: /^engagements$/i }).first().click();
  await page.getByText(/RC Validation/i).first().click();
  await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 20_000 });
  log('opened existing dispatch-ready engagement');

  // dispatch a full pentest (retry to absorb the sub-second gate-visibility race)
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
  expect(opened, 'run dispatched (row visible)').toBe(true);
  await expect(page.getByRole('heading', { name: /full penetration test/i })).toBeVisible({ timeout: 15_000 });
  log('run dispatched — monitoring for incremental findings + HITL gates');

  // Validate the new Live Terminal drawer renders + streams engine output.
  await page.getByRole('button', { name: /live terminal/i }).click().catch(() => {});
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${SHOTS}/terminal-drawer.png`, fullPage: true }).catch(() => {});
  const termLines = await page.locator('text=/\\d+ lines ·/').first().innerText().catch(() => '');
  log(`live terminal drawer opened — ${termLines || 'header not read'}`);

  // ── monitor loop: track findings-over-time; approve every gate ──
  let maxFindings = 0;
  let approvals = 0;
  let gateAppeared = false;
  let incrementalProven = false;
  const approveBtn = page.getByRole('button', { name: /approve & run/i });
  const deadline = Date.now() + 25 * 60_000;

  while (Date.now() < deadline) {
    await page.reload().catch(() => {});
    // Wait for the workspace to actually render before reading state (avoids a race where
    // the reloaded page hasn't fetched the run yet and looks "ended").
    await page.getByRole('heading', { name: /full penetration test/i }).waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const statusText = (await page.locator('.rc-pill').first().innerText().catch(() => '')).toLowerCase();
    const terminal = /completed|failed|cancelled|stopped/.test(statusText);
    const active = /running|queued|awaiting|rescheduling/.test(statusText);
    const fc = await findingsCount(page);
    if (fc > maxFindings) {
      maxFindings = fc;
      log(`findings now ${fc} (status ${statusText || '?'})`);
      await page.screenshot({ path: `${SHOTS}/findings-${fc}.png`, fullPage: true }).catch(() => {});
    }
    if (fc > 0 && active && !incrementalProven) {
      incrementalProven = true;
      log(`✅ FIX B proven — ${fc} finding(s) surfaced while the run is still ACTIVE (incremental)`);
    }
    if (await approveBtn.isVisible().catch(() => false)) {
      gateAppeared = true;
      await page.screenshot({ path: `${SHOTS}/gate-${approvals + 1}.png`, fullPage: true }).catch(() => {});
      await approveBtn.click().catch(() => {});
      approvals += 1;
      log(`✅ FIX A — HITL approval card appeared; approved gate #${approvals}`);
      await page.waitForTimeout(4000);
    }
    if (terminal) { log(`run reached terminal state (${statusText})`); break; }
    if (incrementalProven && gateAppeared && approvals >= 1) {
      log('both fixes validated — leaving the run LIVE for the operator');
      break;
    }
    await page.waitForTimeout(12_000);
  }

  log(`SUMMARY: maxFindings=${maxFindings} incremental=${incrementalProven} gateAppeared=${gateAppeared} approvals=${approvals}`);
  await page.screenshot({ path: `${SHOTS}/final.png`, fullPage: true }).catch(() => {});
  expect(incrementalProven, 'FIX B: findings surfaced incrementally while active').toBe(true);
  expect(gateAppeared, 'FIX A: HITL approval prompt fired').toBe(true);
  expect(maxFindings, 'at least one finding').toBeGreaterThan(0);
});
