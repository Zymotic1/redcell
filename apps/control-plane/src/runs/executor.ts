/**
 * Governed run executor.
 *
 * HARD RULE (Rule 1 — do not violate): RedCell NEVER performs testing itself. All
 * reconnaissance, scanning, enumeration, and exploitation is executed by the reused
 * PentAGI engine (its agents, its sandboxed tool containers). This module only
 * DISPATCHES a governed run to the engine and relays human-in-the-loop decisions.
 * There is no local recon/scan/exploit path, and there is no fallback executor: if
 * the engine is unavailable, a run FAILS CLOSED — it is never run by RedCell code.
 */
import { serviceClient } from '../supabase.ts';
import { engineConfigured, putUserInput } from '../engine/client.ts';
import { executePentagiRun } from './pentagi.ts';

const svc = serviceClient();

async function activity(
  orgId: string,
  engagementId: string,
  runId: string,
  action: string,
  decision: string,
  subject: string,
  meta: Record<string, unknown> = {},
) {
  await svc.from('audit_events').insert({
    org_id: orgId,
    engagement_id: engagementId,
    actor: 'engine',
    action,
    decision,
    subject,
    meta: { ...meta, run_id: runId },
  });
}

/**
 * Resume a run paused on a HITL gate by relaying the operator's decision to the paused
 * PentAGI flow. There is no RedCell-side exploitation — approval only tells the engine's
 * agents to proceed (or not) with the action THEY requested.
 */
export async function resumeRun(runId: string, approved: boolean, grant?: string | null): Promise<void> {
  const { data: run } = await svc
    .from('runs')
    .select('id, org_id, engagement_id, status, engine_ref')
    .eq('id', runId)
    .single();
  if (!run || run.status !== 'awaiting_approval') return;
  const orgId = run.org_id as string;
  const engagementId = run.engagement_id as string;
  const engineRef = (run as { engine_ref?: string | null }).engine_ref ?? null;

  // A HITL pause always originates from a live PentAGI flow. With PentAGI as the only
  // executor, a paused run with no engine flow is an inconsistent state — fail closed
  // rather than run anything locally.
  if (!engineRef) {
    await activity(
      orgId,
      engagementId,
      runId,
      'run.error',
      'blocked',
      'no engine flow to resume — PentAGI is the only authorized executor',
    );
    await svc.from('runs').update({ status: 'failed' }).eq('id', runId);
    return;
  }

  await activity(
    orgId,
    engagementId,
    runId,
    approved ? 'hitl.approve' : 'hitl.deny',
    approved ? 'allowed' : 'blocked',
    approved ? 'exploitation approved by operator' : 'exploitation denied by operator',
    { flow_id: engineRef },
  );
  // The agent may have offered SEVERAL distinct gated actions and asked the operator to pick which
  // (e.g. "reply APPROVED A" / "APPROVED A,B"). A bare "APPROVED" left it re-asking for the letter,
  // which loops forever. So carry the operator's explicit selection into the reply, defaulting to
  // ALL (approve everything requested). The reply MUST begin with "APPROVED" for the agent to act.
  const sel = (grant ?? '').trim();
  const grantLabel = sel && !/^all$/i.test(sel) ? sel.toUpperCase() : 'ALL';
  const verdict = approved
    ? `APPROVED ${grantLabel} — proceed now with the gated action(s) you requested` +
      (grantLabel === 'ALL'
        ? ' (this approves EVERY action/option you listed). '
        : ` (approving exactly: ${grantLabel}). `) +
      'If you presented lettered options, treat this as selecting ' +
      `${grantLabel}. Do NOT re-request approval or ask the operator to restate the selection — execute ` +
      'the approved action(s), record full evidence for each, then ask whether to hand over an ' +
      'interactive session or continue post-exploitation.'
    : 'DENIED: do not perform the exploitation action. Continue non-exploitation assessment and reporting only.';
  // Resume the poll loop BEFORE delivering the verdict so it is streaming again.
  await svc.from('runs').update({ status: 'running' }).eq('id', runId);
  await putUserInput(engineRef, verdict).catch(() => {});
}

/**
 * Dispatch a run. PentAGI is the ONLY authorized execution path. If the engine is not
 * configured/available, the run fails closed with an audited error — RedCell does not,
 * and must not, perform any testing itself.
 */
export async function executeRun(runId: string): Promise<void> {
  if (process.env.ENGINE_MODE === 'pentagi' && engineConfigured()) {
    return executePentagiRun(runId);
  }
  const { data: run } = await svc
    .from('runs')
    .select('id, org_id, engagement_id')
    .eq('id', runId)
    .single();
  if (!run) return;
  const orgId = run.org_id as string;
  const engagementId = run.engagement_id as string;
  await activity(
    orgId,
    engagementId,
    runId,
    'run.error',
    'blocked',
    'PentAGI engine unavailable — assessments execute only through the engine; there is no fallback executor.',
    { reason: 'engine-unavailable' },
  );
  await svc.from('runs').update({ status: 'failed' }).eq('id', runId);
}
