import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * FULL UX SMOKE TEST (user perspective, browser-driven).
 *
 * Drives the REAL console UI end-to-end: login → client → engagement → single-IP scope
 * (10.88.12.226, OWASP Juice Shop) → authorization → dispatch a governed run → observe
 * that PentAGI (the only executor) runs and streams live activity → exercise pause/stop
 * (container teardown) → sessions UX. Playwright only OPERATES the UX; PentAGI performs
 * all testing. Records every issue instead of failing fast, and prints a report.
 *
 * Data is `E2E `/`Smoke ` prefixed so global-teardown purges it.
 */
const EMAIL = 'founder@redcell.local';
const PASSWORD = 'Validate-M1-2026!';
const stamp = Date.now();
const SHOTS = 'C:/Users/Owner/AppData/Local/Temp/claude/c--Users-Owner-Desktop-redcell-platform/2d7da31b-7635-45b9-a253-ccfad5a5b37d/scratchpad/smoke';
mkdirSync(SHOTS, { recursive: true });

const issues: string[] = [];
const notes: string[] = [];
function issue(msg: string) {
  issues.push(msg);
  console.log(`  ✗ ISSUE: ${msg}`);
}
function note(msg: string) {
  notes.push(msg);
  console.log(`  • ${msg}`);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
}

test('full UX smoke: single IP → PentAGI pentest → run controls → sessions', async ({ page }) => {
  test.setTimeout(10 * 60_000);

  // ── Capture UX-level failures throughout ────────────────────────────────
  page.on('pageerror', (e) => issue(`Uncaught page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Download the React DevTools/i.test(m.text()))
      issue(`Console error: ${m.text().slice(0, 200)}`);
  });
  page.on('requestfailed', (r) => {
    const u = r.url();
    if (/\/api\//.test(u)) issue(`Failed API request: ${r.method()} ${u} — ${r.failure()?.errorText}`);
  });
  page.on('dialog', (d) => d.accept()); // auto-accept confirm() dialogs (pause/stop)

  // ── Step 1: landing + login ─────────────────────────────────────────────
  try {
    await page.goto('/');
    await expect(page.getByText('RedCell').first()).toBeVisible();
    await page.getByRole('link', { name: /log in/i }).first().click();
    await page.getByLabel(/work email/i).fill(EMAIL);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole('button', { name: /^log in$/i }).click();
    const onboarding = page.getByRole('heading', { name: /name your firm/i });
    const portfolio = page.getByRole('heading', { name: /portfolio/i });
    await expect(onboarding.or(portfolio)).toBeVisible({ timeout: 20_000 });
    if (await onboarding.isVisible()) {
      await page.getByLabel(/firm name/i).fill(`E2E Firm ${stamp}`);
      await page.getByRole('button', { name: /create firm/i }).click();
      await expect(portfolio).toBeVisible({ timeout: 20_000 });
    }
    note('Step 1 login OK');
    await shot(page, '01-portfolio');
  } catch (e) {
    issue(`Step 1 login/landing failed: ${(e as Error).message}`);
    await shot(page, '01-login-FAIL');
    throw e; // cannot continue without a session
  }

  // ── Step 2: create client ───────────────────────────────────────────────
  const clientName = `E2E Smoke Client ${stamp}`;
  try {
    await page.getByRole('link', { name: /^clients$/i }).click();
    await page.getByRole('button', { name: /add client/i }).first().click();
    await page.getByLabel(/client name/i).fill(clientName);
    await page.getByRole('button', { name: /save client/i }).click();
    await expect(page.getByText(clientName)).toBeVisible();
    note('Step 2 client created');
  } catch (e) {
    issue(`Step 2 create client failed: ${(e as Error).message}`);
    await shot(page, '02-client-FAIL');
  }

  // ── Step 3: create engagement (single-IP intent) ────────────────────────
  const engName = `Smoke ${stamp}`;
  try {
    await page.getByRole('link', { name: /^engagements$/i }).first().click();
    await page.locator('.page').getByRole('link', { name: /new engagement/i }).first().click();
    await expect(page.getByRole('heading', { name: /new engagement/i })).toBeVisible();
    await page.getByRole('combobox').first().selectOption({ label: clientName });
    await page.getByPlaceholder(/External Web App Pentest/i).fill(engName);
    await page.getByRole('button', { name: /^Next$/ }).click();
    await page.getByRole('link', { name: /^engagements$/i }).first().click();
    await page.getByText(engName).click();
    await expect(page.getByText(/not ready to dispatch/i)).toBeVisible();
    note('Step 3 engagement created (not-ready as expected)');
    await shot(page, '03-engagement');
  } catch (e) {
    issue(`Step 3 create engagement failed: ${(e as Error).message}`);
    await shot(page, '03-engagement-FAIL');
  }

  // ── Step 4: scope = SINGLE IP + authorization ───────────────────────────
  try {
    await page.getByRole('link', { name: 'Scope & Authorization', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^scope$/i })).toBeVisible();
    await page.getByPlaceholder('10.88.12.226/32').fill('10.88.12.226/32');
    await page.getByRole('button', { name: /add target/i }).click();
    await expect(page.getByText('10.88.12.226/32')).toBeVisible();
    // Sign authorization
    await page.getByLabel(/approver name/i).fill('E2E Approver');
    await page.getByLabel(/approver email/i).fill('approver@e2e.test');
    await page.getByLabel(/valid from/i).fill('2026-01-01');
    await page.getByLabel(/valid to/i).fill('2026-12-31');
    await page.getByRole('button', { name: /sign & authorize/i }).click();
    await expect(page.getByRole('status').filter({ hasText: /authorized/i })).toBeVisible({ timeout: 20_000 });
    note('Step 4 single-IP scope + authorization OK');
    await shot(page, '04-authorized');
  } catch (e) {
    issue(`Step 4 scope/authorization failed: ${(e as Error).message}`);
    await shot(page, '04-scope-FAIL');
  }

  // ── Step 5: overview should now be READY ────────────────────────────────
  try {
    await page.getByRole('link', { name: /overview/i }).first().click();
    await expect(page.getByText(/ready to dispatch runs/i)).toBeVisible({ timeout: 15_000 });
    // Expectation check: does a single IP alone set up a FULL pentest, or does it need a
    // hand-written exploit objective? Record the default objective for the report.
    note('Step 5 overview READY');
    await shot(page, '05-ready');
  } catch (e) {
    issue(`Step 5 readiness gate failed: ${(e as Error).message}`);
  }

  // ── Step 6: dispatch a governed run ─────────────────────────────────────
  let dispatched = false;
  try {
    await page.getByRole('link', { name: /^runs$/i }).click();
    const runForm = page.locator('form', { hasText: /dispatch governed run/i });
    await expect(runForm).toBeVisible();
    const objInput = runForm.getByRole('textbox');
    const defaultObjective = await objInput.inputValue();
    note(`Default run objective is: "${defaultObjective}"`);
    if (/recon|enumerat/i.test(defaultObjective) && !/exploit/i.test(defaultObjective)) {
      issue(
        `Default objective is recon-only ("${defaultObjective}"). A single IP does NOT auto-configure a FULL exploit pentest — the operator must hand-write an exploit objective. Gap vs. "single IP → full pentest" expectation.`,
      );
    }
    // Drive the capability: set an exploit-oriented objective (as a user would to get exploitation).
    await objInput.fill(
      'Full penetration test of the web application at http://10.88.12.226:3000. Enumerate, find vulnerabilities, and (with approval) exploit them — including SQL injection auth bypass — capturing proof.',
    );
    await runForm.getByRole('button', { name: /dispatch governed run/i }).click();
    // A run row should appear.
    await expect(page.getByText(/http:\/\/10\.88\.12\.226:3000/i).first()).toBeVisible({ timeout: 20_000 });
    dispatched = true;
    note('Step 6 run dispatched');
    await shot(page, '06-dispatched');
  } catch (e) {
    issue(`Step 6 dispatch failed: ${(e as Error).message}`);
    await shot(page, '06-dispatch-FAIL');
  }

  // ── Step 7: open run workspace, confirm PentAGI runs + streams ──────────
  if (dispatched) {
    try {
      await page.getByText(/http:\/\/10\.88\.12\.226:3000/i).first().click();
      await expect(page.getByRole('heading', { name: /10\.88\.12\.226/i })).toBeVisible({ timeout: 15_000 });
      await shot(page, '07-workspace');

      // Fail-closed check: it must NOT immediately error "engine unavailable".
      const engineDown = page.getByText(/engine unavailable|no fallback/i);
      // Wait for PentAGI to spin up + stream activity (createFlow provisions a container).
      // Success signal: status becomes running AND either progress steps or activity appear.
      const runningPill = page.getByText(/^running$/i);
      const progress = page.getByText(/\d+\s*\/\s*\d+\s*steps/i);
      const activityAny = page.locator('text=/engine|Mapping|Enumerat|scan|recon|nmap|Establish/i').first();
      const deadline = Date.now() + 5 * 60_000;
      let streaming = false;
      while (Date.now() < deadline) {
        if (await engineDown.isVisible().catch(() => false)) {
          issue('Run errored with engine-unavailable — PentAGI was not reachable at dispatch.');
          break;
        }
        if (
          (await progress.first().isVisible().catch(() => false)) ||
          (await activityAny.isVisible().catch(() => false))
        ) {
          streaming = true;
          break;
        }
        await page.waitForTimeout(5000);
        await page.reload().catch(() => {});
      }
      if (streaming) {
        note('Step 7 PentAGI is running and streaming live activity into the workspace ✅');
        await shot(page, '07-streaming');
        // Capture what the plan/activity looks like (to spot hardcoded/ineffective prompting).
        const activityText = (await page.locator('.page').innerText().catch(() => '')) || '';
        const snippet = activityText.replace(/\s+/g, ' ').slice(0, 1200);
        note(`Workspace snapshot: ${snippet}`);
      } else if (!(await engineDown.isVisible().catch(() => false))) {
        issue('No live activity/progress appeared within 5 min of dispatch (PentAGI slow to stream or stuck).');
      }
      await expect(runningPill.or(page.getByText(/awaiting_approval/i))).toBeVisible({ timeout: 5000 }).catch(() => {});
    } catch (e) {
      issue(`Step 7 run workspace observation failed: ${(e as Error).message}`);
      await shot(page, '07-workspace-FAIL');
    }

    // ── Step 8: pause/stop controls terminate containers ──────────────────
    try {
      const stopBtn = page.getByRole('button', { name: /^stop$/i });
      if (await stopBtn.isVisible().catch(() => false)) {
        await stopBtn.click(); // dialog auto-accepted
        await expect(page.getByText(/container.*terminated|status (cancelled|stopped)/i)).toBeVisible({ timeout: 30_000 });
        note('Step 8 Stop worked — containers terminated via UX ✅');
        await shot(page, '08-stopped');
      } else {
        issue('Step 8: Stop control not visible while run active.');
      }
    } catch (e) {
      issue(`Step 8 stop/teardown failed or unconfirmed: ${(e as Error).message}`);
      await shot(page, '08-stop-FAIL');
    }
  }

  // ── Step 9: sessions (shell takeover) UX present ────────────────────────
  try {
    await page.getByRole('link', { name: /^sessions$/i }).click();
    await expect(page.getByRole('button', { name: /open session/i })).toBeVisible({ timeout: 15_000 });
    note('Step 9 Sessions UX (Open session) present ✅');
    await shot(page, '09-sessions');
  } catch (e) {
    issue(`Step 9 sessions UX failed: ${(e as Error).message}`);
  }

  // ── Report ──────────────────────────────────────────────────────────────
  console.log('\n══════════════ SMOKE TEST REPORT ══════════════');
  console.log(`NOTES (${notes.length}):`);
  notes.forEach((n) => console.log(`  • ${n}`));
  console.log(`\nISSUES (${issues.length}):`);
  issues.forEach((i, k) => console.log(`  ${k + 1}. ${i}`));
  console.log('════════════════════════════════════════════════\n');
});
