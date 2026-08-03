/**
 * Sessions service — governs the operator takeover flow. Opening a session requires
 * a valid signed authorization + an in-scope target. EVERY command is run through the
 * governor (scope + authorization + tool-class + persistence-off + HITL), recorded
 * with its decision, and audited. Only allowed, non-gated (or approved) commands
 * reach a broker.
 */
import {
  canDispatchRun,
  evaluateScope,
  type AuthorizationRecord,
  type ScopeEntry,
} from '@redcell/policy';
import { governCommand, moduleForVerb, type GovernDecision } from '@redcell/sessions';
import { serviceClient } from '../supabase.ts';
import { loadEngagementProfile } from '../compliance/store.ts';
import { brokerFor } from './brokers.ts';
import { dispatchExploitFlow, relayToFlow, type ExploitCandidateInput } from '../runs/pentagi.ts';
import { stopFlow } from '../engine/client.ts';
import { terminateFlowContainers } from '../engine/containers.ts';

const svc = serviceClient();

// Out-of-process C2 tools we still broker directly; everything else runs through PentAGI.
const EXTERNAL_BROKERS = ['metasploit', 'sliver'];

// Persistence/destructive intent is hard-blocked in an operator session even when PentAGI is
// driving — persistence stays OFF and we never allow production-impacting teardown commands.
const PERSIST_DESTRUCTIVE =
  /\b(crontab|systemctl\s+enable|rc\.local|useradd|adduser|authorized_keys|schtasks|reg\s+add|new-service|mkfs|shutdown|reboot|halt|dd\s+if=)|:\(\)\s*\{|rm\s+-rf\s+\/(?:\s|$)/i;

function guardPentagiCommand(command: string): { blocked: boolean; reason: string } {
  if (!command.trim()) return { blocked: true, reason: 'empty-command' };
  if (PERSIST_DESTRUCTIVE.test(command)) {
    return { blocked: true, reason: 'persistence/destructive action blocked (persistence stays off)' };
  }
  return { blocked: false, reason: 'allowed' };
}

async function audit(
  orgId: string,
  engagementId: string,
  sessionId: string,
  action: string,
  decision: string,
  subject: string,
  meta: Record<string, unknown> = {},
) {
  await svc.from('audit_events').insert({
    org_id: orgId,
    engagement_id: engagementId,
    actor: 'operator',
    action,
    decision,
    subject,
    meta: { ...meta, session_id: sessionId },
  });
}

async function loadGovernanceInputs(engagementId: string): Promise<{
  scope: ScopeEntry[];
  authorization: AuthorizationRecord | null;
  allowedToolClasses: import('@redcell/policy').ActionClass[];
}> {
  const [{ data: scopeRows }, { data: authRow }] = await Promise.all([
    svc.from('scope_targets').select('kind, value, in_scope').eq('engagement_id', engagementId),
    svc
      .from('authorizations')
      .select('status, approver_name, signature, valid_from, valid_to')
      .eq('engagement_id', engagementId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const profile = await loadEngagementProfile(engagementId);
  return {
    scope: (scopeRows ?? []) as ScopeEntry[],
    authorization: (authRow as AuthorizationRecord) ?? null,
    allowedToolClasses: profile ? profile.constraints.allowed_tool_classes : [],
  };
}

export interface OpenResult {
  ok: boolean;
  sessionId?: string;
  error?: string;
}

/**
 * Open a governed session against an in-scope target (requires valid signed auth + scope).
 * Default path is PentAGI-driven: dispatch an engine flow that exploits the operator-selected,
 * approved vulnerability and hands over an interactive foothold. External C2 brokers
 * (Metasploit/Sliver) remain available out-of-process. RedCell itself never executes.
 */
export async function openSession(
  orgId: string,
  engagementId: string,
  target: string,
  broker: string,
  candidateId?: string | null,
): Promise<OpenResult> {
  const { scope, authorization } = await loadGovernanceInputs(engagementId);
  const gate = canDispatchRun({ authorization, scope });
  if (!gate.allowed) return { ok: false, error: `not authorized: ${gate.reasons.join(', ')}` };
  const scopeCheck = evaluateScope(target, scope);
  if (!scopeCheck.allowed) return { ok: false, error: `target out of scope: ${scopeCheck.reason}` };

  const external = EXTERNAL_BROKERS.includes(broker);
  const effectiveBroker = external ? broker : 'pentagi';

  // PentAGI path: dispatch a flow to exploit the approved candidate (or a generic interactive
  // session against the target) and bind the flow to the session.
  let engineRef: string | null = null;
  type CandidateRow = { id: string; label: string; target: string; approach: string | null; rationale: string | null };
  let candidate: CandidateRow | null = null;
  if (!external) {
    if (candidateId) {
      const { data: c } = await svc
        .from('exploit_candidates')
        .select('id, label, target, approach, rationale')
        .eq('id', candidateId)
        .eq('org_id', orgId)
        .eq('engagement_id', engagementId)
        .maybeSingle();
      if (!c) return { ok: false, error: 'exploit candidate not found' };
      candidate = c as CandidateRow;
    }
    const candInput: ExploitCandidateInput = candidate
      ? { label: candidate.label, target: candidate.target, approach: candidate.approach, rationale: candidate.rationale }
      : {
          label: 'Interactive operator session',
          target,
          approach: 'Establish an interactive foothold on the target and await operator commands.',
        };
    try {
      engineRef = await dispatchExploitFlow({ orgId, scope, candidate: candInput });
    } catch (e) {
      return { ok: false, error: `engine dispatch failed: ${(e as Error).message}` };
    }
  }

  const { data, error } = await svc
    .from('sessions')
    .insert({
      org_id: orgId,
      engagement_id: engagementId,
      broker: effectiveBroker,
      target,
      status: 'active',
      engine_ref: engineRef,
      candidate_id: candidate?.id ?? null,
    })
    .select('id')
    .single();
  if (error) return { ok: false, error: error.message };
  const sessionId = (data as { id: string }).id;
  if (candidate) {
    await svc.from('exploit_candidates').update({ status: 'exploiting', session_id: sessionId }).eq('id', candidate.id);
  }
  await audit(orgId, engagementId, sessionId, 'session.open', 'allowed', target, {
    broker: effectiveBroker,
    engine_ref: engineRef,
    candidate: candidate?.label ?? null,
  });
  return { ok: true, sessionId };
}

async function runBroker(
  session: { id: string; org_id: string; engagement_id: string; broker: string; target: string },
  decision: GovernDecision,
  scope: ScopeEntry[],
): Promise<{ status: 'executed' | 'failed'; output: string }> {
  const mod = moduleForVerb(decision.command.trim().split(/\s+/)[0] ?? '');
  if (!mod) return { status: 'failed', output: 'unknown module' };
  if (mod.module === 'meta.help') {
    return { status: 'executed', output: 'Modules: see the catalog panel.' };
  }
  const broker = brokerFor(session.broker);
  const res = await broker.exec(session.target, mod, scope);
  return { status: res.ok ? 'executed' : 'failed', output: res.output };
}

export interface CommandResult {
  id: string;
  status: string;
  decision: string;
  reason: string;
  output: string | null;
}

/** Submit an operator command → govern → (execute | gate | block), recorded + audited. */
export async function submitCommand(
  orgId: string,
  sessionId: string,
  command: string,
): Promise<CommandResult | { error: string }> {
  const { data: session } = await svc
    .from('sessions')
    .select('id, org_id, engagement_id, broker, target, status, engine_ref')
    .eq('id', sessionId)
    .eq('org_id', orgId)
    .maybeSingle();
  if (!session) return { error: 'session not found' };
  if ((session as { status: string }).status !== 'active') return { error: 'session is closed' };
  const s = session as {
    id: string;
    org_id: string;
    engagement_id: string;
    broker: string;
    target: string;
    engine_ref: string | null;
  };

  // PentAGI-driven session: the operator's command is relayed to the bound engine flow, which
  // executes it in the established foothold and returns output. Persistence/destructive intent is
  // hard-blocked; scope is fixed to the session target + the sandbox egress allowlist.
  if (s.broker === 'pentagi') {
    if (!s.engine_ref) return { error: 'session has no bound engine flow' };
    const guard = guardPentagiCommand(command);
    const decisionLabel = guard.blocked ? 'blocked' : 'allowed';
    const status = guard.blocked ? 'blocked' : 'executed';
    const output = guard.blocked
      ? null
      : await relayToFlow(s.engine_ref, command).catch((e) => `relay error: ${(e as Error).message}`);
    const { data: cmd } = await svc
      .from('session_commands')
      .insert({
        org_id: orgId,
        session_id: sessionId,
        command,
        module: 'pentagi.relay',
        action_class: 'postex',
        decision: decisionLabel,
        status,
        reason: guard.reason,
        output,
      })
      .select('id')
      .single();
    await audit(orgId, s.engagement_id, sessionId, `command.${decisionLabel}`, decisionLabel, command, {
      via: 'pentagi',
      engine_ref: s.engine_ref,
      reason: guard.reason,
    });
    return { id: (cmd as { id: string }).id, status, decision: decisionLabel, reason: guard.reason, output };
  }

  const { scope, authorization, allowedToolClasses } = await loadGovernanceInputs(s.engagement_id);
  const decision = governCommand({
    command,
    sessionTarget: s.target,
    scope,
    authorization,
    allowedToolClasses,
    persistenceEnabled: false, // persistence stays off
  });

  const decisionLabel = decision.blocked ? 'blocked' : decision.gated ? 'gated' : 'allowed';
  let status: string = decision.blocked ? 'blocked' : decision.gated ? 'pending_approval' : 'executed';
  let output: string | null = null;

  if (decision.allowed && !decision.gated) {
    const run = await runBroker(s, decision, scope);
    status = run.status;
    output = run.output;
  }

  const { data: cmd } = await svc
    .from('session_commands')
    .insert({
      org_id: orgId,
      session_id: sessionId,
      command,
      module: decision.module,
      action_class: decision.actionClass,
      decision: decisionLabel,
      status,
      reason: decision.reason,
      output,
    })
    .select('id')
    .single();

  await audit(orgId, s.engagement_id, sessionId, `command.${decisionLabel}`, decisionLabel, command, {
    module: decision.module,
    action_class: decision.actionClass,
    reason: decision.reason,
  });

  return {
    id: (cmd as { id: string }).id,
    status,
    decision: decisionLabel,
    reason: decision.reason,
    output,
  };
}

/** Approve/deny a gated command; on approval it is re-governed then executed. */
export async function gateCommand(
  orgId: string,
  commandId: string,
  approve: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const { data: cmd } = await svc
    .from('session_commands')
    .select('id, session_id, command, status')
    .eq('id', commandId)
    .eq('org_id', orgId)
    .maybeSingle();
  if (!cmd) return { ok: false, error: 'command not found' };
  if ((cmd as { status: string }).status !== 'pending_approval') {
    return { ok: false, error: 'command is not awaiting approval' };
  }
  const c = cmd as { id: string; session_id: string; command: string };
  const { data: session } = await svc
    .from('sessions')
    .select('id, org_id, engagement_id, broker, target')
    .eq('id', c.session_id)
    .single();
  const s = session as {
    id: string;
    org_id: string;
    engagement_id: string;
    broker: string;
    target: string;
  };

  if (!approve) {
    await svc.from('session_commands').update({ status: 'denied' }).eq('id', commandId);
    await audit(orgId, s.engagement_id, s.id, 'command.deny', 'blocked', c.command);
    return { ok: true };
  }

  // Re-govern at approval time (authorization may have changed).
  const { scope, authorization, allowedToolClasses } = await loadGovernanceInputs(s.engagement_id);
  const decision = governCommand({
    command: c.command,
    sessionTarget: s.target,
    scope,
    authorization,
    allowedToolClasses,
    persistenceEnabled: false,
  });
  if (decision.blocked) {
    await svc.from('session_commands').update({ status: 'blocked', reason: decision.reason }).eq('id', commandId);
    await audit(orgId, s.engagement_id, s.id, 'command.blocked', 'blocked', c.command, {
      reason: decision.reason,
    });
    return { ok: true };
  }
  await audit(orgId, s.engagement_id, s.id, 'command.approve', 'allowed', c.command);
  const run = await runBroker(s, decision, scope);
  await svc
    .from('session_commands')
    .update({ status: run.status, output: run.output })
    .eq('id', commandId);
  return { ok: true };
}

export async function closeSession(orgId: string, sessionId: string): Promise<void> {
  const { data: s } = await svc
    .from('sessions')
    .select('engagement_id, engine_ref, candidate_id')
    .eq('id', sessionId)
    .eq('org_id', orgId)
    .maybeSingle();
  const sess = s as { engagement_id: string; engine_ref: string | null; candidate_id: string | null } | null;
  // Tear down the bound PentAGI flow + its sandbox container so nothing keeps running/bleeding.
  if (sess?.engine_ref) {
    await stopFlow(sess.engine_ref).catch(() => {});
    await terminateFlowContainers(sess.engine_ref).catch(() => ({ removed: [] }));
  }
  await svc.from('sessions').update({ status: 'closed' }).eq('id', sessionId).eq('org_id', orgId);
  // The candidate was actioned in this session — mark it exploited so it drops off the "to do" list.
  if (sess?.candidate_id) {
    await svc.from('exploit_candidates').update({ status: 'exploited' }).eq('id', sess.candidate_id);
  }
  if (sess) await audit(orgId, sess.engagement_id, sessionId, 'session.close', 'allowed', sessionId, { engine_ref: sess.engine_ref });
}
