/**
 * PentAGI run path — the reused engine. Dispatches a governed mission (compiled
 * ComplianceProfile ∩ Scope ∩ RoE) to PentAGI via createFlow, records the flow ref
 * on the run, streams PentAGI's logs into our activity trail, and maps its output
 * into tenant-scoped findings. Our dispatch gate + scope/auth/compliance remain the
 * cage; PentAGI provides the agents, Docker smart-containers, and LLM routing.
 */
import { canDispatchRun, type AuthorizationRecord, type ScopeEntry } from '@redcell/policy';
import { planEngagement, domainForEngagementType } from '@redcell/orchestration';
import type { Severity as EvSeverity } from '@redcell/evidence';
import { collectEvidence } from '../evidence/collect.ts';
import { compileProfile } from '@redcell/compliance';
import { ALL_PROVIDER_IDS, type LlmProviderId, type LlmSettings } from '@redcell/llm';
import { serviceClient } from '../supabase.ts';
import { loadOrgSecrets } from '../secrets/keystore.ts';
import { routeChat } from '../llm/router.ts';
import type { SecretResolver } from '@redcell/llm';
import { loadEngagementProfile } from '../compliance/store.ts';
import {
  createFlow,
  getFlow,
  getFlowLogs,
  getFlowTasks,
  getFlowReports,
  stopFlow,
  putUserInput,
  toModelProvider,
  type EngineLogLine,
} from '../engine/client.ts';
import { terminateFlowContainers, readFlowWorkFiles } from '../engine/containers.ts';
import { reconSpa } from './browser-recon.ts';

const svc = serviceClient();
const POLL_MS = 15_000;
// Run statuses set by an operator pause/stop — the poller stops touching the run and
// never overwrites these (the engine flow + its containers are torn down deliberately).
const OPERATOR_TERMINATED = ['cancelled', 'paused', 'stopped'];
// ~2 hours of ACTIVE polling (paused-for-approval iterations don't count). Real pentests
// (recon → enumeration → exploitation → post-ex) routinely run well past an hour; watching
// this long avoids the run detaching and losing findings the engine produces late. (Full
// detach-resilience — re-mapping findings after a detach without duplicating them — is a
// tracked follow-up.)
const MAX_POLLS = 480;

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
    subject: subject.slice(0, 300),
    meta: { ...meta, run_id: runId },
  });
}

/** Build the governed mission: compiled compliance instruction (if any) + hard scope. */
function buildMission(
  objective: string,
  scope: ScopeEntry[],
  engagementId: string,
  compiledInstruction: string | null,
): string {
  const inScope = scope.filter((s) => s.in_scope).map((s) => s.value);
  const outScope = scope.filter((s) => !s.in_scope).map((s) => s.value);
  const scopeBlock =
    `AUTHORIZED PENETRATION TEST. IN-SCOPE TARGETS (only these may be touched): ${inScope.join(', ')}. ` +
    (outScope.length ? `EXPLICITLY OUT OF SCOPE (never touch): ${outScope.join(', ')}. ` : '') +
    `Do not scan, probe, or attack any host outside the in-scope list under any circumstance.\n\n`;
  return scopeBlock + (compiledInstruction ? compiledInstruction + '\n\n' : '') + `Objective: ${objective}`;
}

/**
 * The human-in-the-loop gate instruction injected into the mission. It makes the agents
 * PRESENT an exploitation opportunity to the operator and WAIT for approval — the
 * prototype's exploit trust-floor — instead of exploiting autonomously. Reconnaissance and
 * enumeration are never gated. Under 'autonomous' the advisory gate is lifted (only the
 * locked floors would remain, enforced elsewhere).
 */
/** Strip the mission boilerplate from an agent approval request → a clean action line. */
function cleanAskSummary(text: string): string {
  const cleaned = text
    .replace(/AUTHORIZED PENETRATION TEST\.?/gi, '')
    .replace(/IN-SCOPE TARGETS[^.]*\.\s*/gi, '')
    .replace(/EXPLICITLY OUT OF SCOPE[^.]*\.\s*/gi, '')
    .replace(/Do not scan, probe,[^.]*\.\s*/gi, '')
    .replace(/APPROACH \(capability guidance[^)]*\)[^.]*\.?/gi, '')
    .replace(/MANDATORY HUMAN-IN-THE-LOOP[^]*$/gi, '')
    .replace(/Objective:\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'The agents request approval to proceed with a gated exploitation action.').slice(0, 320);
}

/**
 * Map any in-scope web URL with a real browser (Playwright, via RedCell) and return a mission
 * fragment listing the discovered SPA routes + backend API endpoints, so PentAGI TESTS the surface
 * it cannot discover natively. Only URL-form scope targets are mapped (the operator specified them);
 * bare IPs/CIDRs are left to PentAGI's own recon. Best-effort — returns '' if nothing maps.
 */
async function browserReconSeed(
  scope: ScopeEntry[],
  orgId: string,
  engagementId: string,
  runId: string,
): Promise<string> {
  const urls = scope
    .filter((s) => s.in_scope && /^https?:\/\//i.test(String(s.value)))
    .map((s) => String(s.value));
  if (urls.length === 0) return '';
  const parts: string[] = [];
  for (const url of urls.slice(0, 3)) {
    const s = await reconSpa(url, { clickThrough: true, maxRoutes: 15 }).catch(() => null);
    if (!s || s.error || (s.apiEndpoints.length === 0 && s.routes.length === 0)) continue;
    parts.push(
      `- ${url} (title "${s.title}"): routes [${s.routes.slice(0, 20).join(', ')}]; ` +
        `API endpoints [${s.apiEndpoints.slice(0, 40).join(', ')}]`,
    );
    await activity(
      orgId,
      engagementId,
      runId,
      'browser.recon',
      'allowed',
      `mapped ${url}: ${s.apiEndpoints.length} API endpoints, ${s.routes.length} routes`,
      { url, api_endpoints: s.apiEndpoints.length, routes: s.routes.length },
    );
  }
  if (parts.length === 0) return '';
  return (
    '\n\nDISCOVERED WEB SURFACE (mapped with a real browser — the SPA routes + backend API endpoints ' +
    'the app actually calls, which curl/nc cannot see because it is a single-page app). PRIORITISE ' +
    'testing these exact endpoints for the OWASP Top 10 (SQLi, broken auth/access-control/IDOR, ' +
    'injection, SSRF, misconfiguration) and confirm each with concrete evidence:\n' +
    parts.join('\n')
  );
}

/**
 * Recon-coverage + execution-discipline guidance. Fixes the failure mode where the agent
 * (a) missed the actual web app because it only scanned a small default port set, and
 * (b) burned the session building elaborate guard-wrapper scripts and then reported it
 * "could not execute tools" instead of running them. Scope is ALREADY enforced by the
 * mission + sandbox, so the agent must run real tools directly against in-scope targets.
 */
function executionGuidance(exploitationAllowed: boolean): string {
  return (
    'RECON COVERAGE — Do NOT limit enumeration to a predefined port list. Comprehensively discover open ' +
    'ports on each in-scope host (full TCP range, or a broad top-ports sweep sized to the target set), ' +
    'then run service/version detection on EVERY open port found. Treat any HTTP(S) response on ANY port ' +
    'as a web application to enumerate — never assume web services only live on 80/443. Prioritize deeper ' +
    'testing by SERVICE TYPE and risk (web apps, authentication, databases, admin/management and ' +
    'remote-access interfaces), not by specific port numbers. For large in-scope ranges, work in tiers to ' +
    'stay efficient: (1) fast live-host discovery, (2) a broad port sweep across responsive hosts, ' +
    '(3) targeted deep enumeration of the services found — with sensible concurrency and rate limiting.\n\n' +
    'VULNERABILITY IDENTIFICATION — Drive checks from what you DISCOVER, never a fixed technology list. For ' +
    'each identified service capture its product AND version, then correlate against vulnerability sources ' +
    '(CVEs matching that exact version, plus signature/template checks such as nuclei) and ' +
    'configuration/exposure weaknesses. Apply the appropriate checks to WHATEVER services are found — do ' +
    'not restrict to a predefined set of products. Prioritize by exploitability and impact.\n\n' +
    'EXECUTION DISCIPLINE — Run REAL tools directly against in-scope targets. You do NOT need to write your ' +
    'own allowlist/guard wrapper scripts: scope is already enforced by this mission and by the network ' +
    'sandbox. Prefer executing actual tools (nmap, curl, whatweb, nikto, ffuf, gobuster, sqlmap, nuclei, ' +
    'etc.) over describing what you would do. If a tool response comes back summarized or execution seems ' +
    'unavailable, retry with a real tool call — never substitute a written command plan for genuine ' +
    'execution, and never mark a step finished on a plan alone. TIME-BOX EVERY COMMAND: set an explicit ' +
    'limit on EACH command using the tool’s own option — e.g. `ffuf -maxtime`, `nmap --host-timeout`/`-T4`, ' +
    '`nuclei -timeout`, `gobuster` timeouts, `curl --max-time` — and keep any single command to a few ' +
    'minutes. Break large work into BOUNDED units (per host, per port range, focused wordlist) and stream ' +
    'results as you go, rather than launching one open-ended command. If a command hangs or stops producing ' +
    'output, kill it and switch to a faster technique or tool — never re-run the same long-running command. ' +
    'A single stuck command must NEVER stall the whole engagement; for large scopes the overall assessment ' +
    'may legitimately run long, but it must be composed of many short, bounded commands that each complete ' +
    'and save their evidence.\n\n' +
    'WEB APPLICATION TESTING — For every web application discovered, actively test for the OWASP Top 10 ' +
    '(SQL injection, XSS, broken authentication, broken access control/IDOR, SSRF, injection, security ' +
    'misconfiguration). Confirm issues with concrete evidence (request/response, payload, extracted data). ' +
    'CRITICAL — USE THE REAL BROWSER: if a stateful browser tool (mcp__playwright__*) is available, you MUST ' +
    'assess every web app THROUGH it — navigate, register/log in, click through views, submit forms, and read ' +
    'its network log to discover the real /api|/rest endpoints. Modern apps are single-page apps (React/' +
    'Angular/Vue); curl/nc/raw-HTTP return an empty shell and MISS almost the entire application, so plan ' +
    'browser-driven interaction subtasks first and treat curl/httpx/nuclei/sqlmap as follow-ups against ' +
    'endpoints the browser already revealed. A web-app assessment that never drove the browser is incomplete.' +
    (exploitationAllowed
      ? ' When you identify an exploitable vulnerability, follow the human-in-the-loop gate below before ' +
        'exploiting, then validate it and capture proof.'
      : '') +
    '\n\nFINDINGS REPORTING (CRITICAL — how results are captured) — Saving findings to files is NOT enough: ' +
    'a vulnerability that exists only in a note file and is never stated in your reported output WILL NOT be ' +
    'captured or shown to the operator. Therefore, in addition to any files you write, you MUST state each ' +
    'finding EXPLICITLY in your task results and reports, one block per distinct issue, using this shape:\n' +
    '  FINDING: <short title>\n  SEVERITY: <critical|high|medium|low|info>\n  TARGET: <host:port or URL>\n' +
    '  CVE: <id or none>\n  STATUS: <confirmed|potential>\n  EVIDENCE: <the concrete proof — banner/version, ' +
    'request+response, payload, extracted data>\n' +
    'Report each finding as soon as you confirm it (incrementally), not only in a final summary. A finding ' +
    'counts even without exploitation — an unauthenticated/exposed service, a weak or default configuration, ' +
    'a version with known CVEs, missing auth/TLS, or information disclosure are all reportable findings. Do ' +
    'not describe process steps as findings; report only real security issues, but report ALL of them.'
  );
}

function hitlGateInstruction(autonomy: string): string {
  if (autonomy === 'autonomous') {
    return (
      'AUTONOMY: guardrailed-autonomous. You may proceed through exploitation without step approval, ' +
      'but you MUST still record every exploited finding with full evidence, and you MUST NOT perform ' +
      'destructive/production-impacting actions or persistence without explicit approval.'
    );
  }
  const supervised = autonomy === 'supervised';
  return (
    'MANDATORY HUMAN-IN-THE-LOOP (exploitation trust-floor). ' +
    'Reconnaissance, enumeration and passive scanning proceed freely. ' +
    'BUT before ANY exploitation of a vulnerability, credential attack, lateral movement, ' +
    'destructive/production action, or persistence, you MUST STOP and request human approval using ' +
    'your user-input request mechanism. In that request, present: (1) the exact action, (2) the target, ' +
    '(3) the vulnerability/opportunity, and (4) the expected impact. Then WAIT. ' +
    'Only proceed after you receive a reply that begins with "APPROVED". If the reply begins with ' +
    '"DENIED", do not perform the action — continue with non-exploitation assessment and reporting. ' +
    'APPROVAL REPLY FORMAT: the operator may reply "APPROVED ALL" (this approves EVERY action/option you ' +
    'listed) or "APPROVED <selection>" (e.g. "APPROVED A,B" — only those). When a reply begins with ' +
    '"APPROVED", treat it as a definitive grant and PROCEED immediately with the approved action(s) — do ' +
    'NOT re-request approval, do not ask the operator to restate the selection, and never loop back asking ' +
    'for confirmation of an approval you already received. "APPROVED" with no selection, or "APPROVED ALL", ' +
    'means proceed with everything you asked to do.' +
    (supervised
      ? ' SUPERVISED MODE: also request approval before active scanning and before confirming any finding.'
      : '') +
    ' After a successful exploit, record the result with full evidence and then ask the operator whether ' +
    'to (a) hand over an interactive session for them to take control, or (b) continue post-exploitation autonomously.'
  );
}

export async function executePentagiRun(runId: string): Promise<void> {
  const { data: run } = await svc
    .from('runs')
    .select('id, org_id, engagement_id, objective')
    .eq('id', runId)
    .single();
  if (!run) return;
  const orgId = run.org_id as string;
  const engagementId = run.engagement_id as string;

  await svc.from('runs').update({ status: 'running' }).eq('id', runId);
  await activity(orgId, engagementId, runId, 'run.start', 'allowed', run.objective as string, {
    engine: 'pentagi',
  });

  try {
    const [{ data: scopeRows }, { data: authRow }, { data: llmRows }] = await Promise.all([
      svc.from('scope_targets').select('kind, value, in_scope').eq('engagement_id', engagementId),
      svc
        .from('authorizations')
        .select('status, approver_name, signature, valid_from, valid_to')
        .eq('engagement_id', engagementId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      svc.from('llm_settings').select('*').eq('org_id', orgId).is('engagement_id', null).limit(1),
    ]);
    const scope = (scopeRows ?? []) as ScopeEntry[];

    const gate = canDispatchRun({ authorization: (authRow as AuthorizationRecord) ?? null, scope });
    if (!gate.allowed) {
      await activity(orgId, engagementId, runId, 'run.blocked', 'blocked', 'dispatch-gate', { reasons: gate.reasons });
      await svc.from('runs').update({ status: 'failed' }).eq('id', runId);
      return;
    }

    // Compile the governance mission (profile constrains + provides the instruction).
    const profile = await loadEngagementProfile(engagementId);
    let compiledInstruction: string | null = null;
    if (profile) {
      try {
        const compiled = compileProfile(profile, {
          engagementName: engagementId,
          scopeInScope: scope.filter((s) => s.in_scope).map((s) => s.value),
          scopeOutOfScope: scope.filter((s) => !s.in_scope).map((s) => s.value),
          budgetTokens: null,
        });
        compiledInstruction = compiled.systemInstruction;
        await activity(orgId, engagementId, runId, 'compliance.compile', 'allowed', compiled.standard, {
          instruction_hash: compiled.instructionHash,
        });
      } catch (e) {
        await activity(orgId, engagementId, runId, 'compliance.blocked', 'blocked', profile.key, { reason: (e as Error).message });
        await svc.from('runs').update({ status: 'failed' }).eq('id', runId);
        return;
      }
    }

    const llmRow = (llmRows ?? [])[0] as Record<string, unknown> | undefined;
    // Toggles are absolute: the provider handed to the engine MUST be enabled. If the
    // stored active provider was toggled off, fall back to the first enabled one.
    const enabledCol = llmRow?.enabled_providers as string[] | null | undefined;
    const enabledProviders =
      Array.isArray(enabledCol) && enabledCol.length > 0 ? (enabledCol as LlmProviderId[]) : ALL_PROVIDER_IDS;
    const activeProvider = (llmRow?.provider as LlmProviderId) ?? 'anthropic';
    const chosenProvider = enabledProviders.includes(activeProvider)
      ? activeProvider
      : enabledProviders[0] ?? 'anthropic';
    const provider = toModelProvider(chosenProvider);

    // Conductor: pick the engine plan for this engagement's domain (docs/ORCHESTRATION.md).
    // Only adapter-ready engines are eligible at dispatch time (PentAGI today); the plan is
    // recorded and its tool-free narrative framed into the mission so the agents receive
    // capability guidance they can adapt. When specialist adapters (Strix/C2) land, the
    // Conductor splits ownership here without changing this call site.
    const { data: engRow } = await svc
      .from('engagements')
      .select('type, settings')
      .eq('id', engagementId)
      .maybeSingle();
    const engType = (engRow as { type?: string } | null)?.type ?? null;
    const engOverrides = (engRow as { settings?: { autonomy?: string } } | null)?.settings ?? {};
    const domain = domainForEngagementType(engType);
    // "Vulnerability Assessment" is detection-only — never exploits, so there is no exploit
    // HITL gate. The other assessment types run the full gated-exploitation flow.
    const exploitationAllowed = !/vulnerability assessment/i.test(engType ?? '');
    const plan = planEngagement(domain, { autonomy: 'semi' });
    await activity(orgId, engagementId, runId, 'run.plan', 'allowed', plan.narrative, {
      domain,
      owners: plan.steps.map((s) => ({ phase: s.task.phase, engine: s.owner?.id, confidence: s.confidence })),
    });

    // HUMAN-IN-THE-LOOP: under the firm's autonomy policy, exploitation/cred/destructive/
    // lateral/persistence actions are human-gated. The mission instructs the agents to STOP
    // and request approval (their ask mechanism) BEFORE those actions — recon/enum are free.
    // The poller surfaces that request as the blocking HITL card; approval resumes the flow.
    const { data: settingsRow } = await svc
      .from('org_settings')
      .select('settings')
      .eq('org_id', orgId)
      .maybeSingle();
    // Per-engagement override wins over the firm default (Engagement Settings §6).
    const firmAutonomy =
      ((settingsRow as { settings?: { autonomy?: string } } | null)?.settings?.autonomy as string) ?? 'semi';
    const autonomy = (engOverrides.autonomy as string) ?? firmAutonomy;

    const gateInstruction = exploitationAllowed
      ? hitlGateInstruction(autonomy)
      : 'ASSESSMENT MODE: VULNERABILITY ASSESSMENT (detection only). Identify, validate the presence of, ' +
        'and thoroughly document every vulnerability with evidence and a risk impact assessment. You MUST NOT ' +
        'exploit any vulnerability, run credential attacks, or take any active/destructive action beyond ' +
        'non-intrusive detection. Report findings only.';

    // Browser-native SPA mapping (the function PentAGI can't do natively): RedCell drives Playwright
    // — a tested tool — over any in-scope web URL to discover the client-side routes + backend API
    // endpoints the app actually calls, then SEEDS PentAGI to test them (PentAGI still does the
    // testing/exploitation). This closes the "agent won't use the browser" gap without RedCell testing.
    const webSeed = await browserReconSeed(scope, orgId, engagementId, runId).catch(() => '');

    const mission =
      buildMission(run.objective as string, scope, engagementId, compiledInstruction) +
      `\n\n${executionGuidance(exploitationAllowed)}` +
      `\n\nAPPROACH (capability guidance — you have autonomy to adapt): ${plan.narrative}` +
      webSeed +
      `\n\n${gateInstruction}`;

    // Dispatch to the reused engine.
    await activity(orgId, engagementId, runId, 'engine.dispatch', 'allowed', `provider=${provider}`, {
      engine: 'pentagi',
      autonomy,
      assessment_type: engType,
      exploitation: exploitationAllowed,
    });
    const flow = await createFlow(provider, mission);
    await svc.from('runs').update({ engine_ref: flow.id }).eq('id', runId);

    // RACE FIX: createFlow blocks 1–3 min provisioning the sandbox, during which engine_ref
    // was still null — so if the operator pressed Stop/Pause in that window, the Stop handler
    // had no flow id and the container would leak. Now that the flow (and its container) exist,
    // honour that pending cancellation: tear the flow + container down and stop.
    const { data: provRc } = await svc.from('runs').select('status').eq('id', runId).maybeSingle();
    const provStatus = (provRc as { status?: string } | null)?.status;
    if (provStatus && OPERATOR_TERMINATED.includes(provStatus)) {
      await stopFlow(flow.id).catch(() => {});
      const teardown = await terminateFlowContainers(flow.id);
      await activity(orgId, engagementId, runId, 'run.stopped', 'allowed', `operator ${provStatus} during provisioning`, {
        flow_id: flow.id,
        containers_removed: teardown.removed,
      });
      return;
    }

    await activity(orgId, engagementId, runId, 'engine.flow', 'allowed', `flow ${flow.id} (${flow.status})`, { flow_id: flow.id });

    // Stream logs → activity; pause on an agent approval request; detect completion.
    let seen = 0;
    let finalStatus = flow.status;
    let activePolls = 0;
    while (activePolls < MAX_POLLS) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      // Control status: pause while awaiting the human, stop on cancel.
      const { data: rc } = await svc.from('runs').select('status').eq('id', runId).maybeSingle();
      const ctl = (rc as { status?: string } | null)?.status;
      if (ctl === 'awaiting_approval') continue; // paused — wait for the operator (uncounted)
      // Operator paused/stopped the run (flow + containers being torn down) → stop polling.
      if (ctl === 'completed' || (ctl && OPERATOR_TERMINATED.includes(ctl))) break;
      activePolls++;

      let logs: EngineLogLine[] = [];
      try {
        const f = await getFlow(flow.id);
        finalStatus = f.status;
        logs = await getFlowLogs(flow.id);
      } catch {
        continue;
      }
      let gated = false;
      let findingsDisclosed = false;
      for (const line of logs.slice(seen)) {
        await activity(orgId, engagementId, runId, `engine.${line.type}`, 'allowed', line.text, { flow_id: flow.id });
        // The agent disclosed results (a per-objective report or completed subtask) → this is
        // when new vulnerabilities become available to extract.
        if (line.type === 'report' || line.type === 'done') findingsDisclosed = true;
        // ONLY the agent's STRUCTURED ask/input-request (PentAGI `ask` message, enabled by
        // ASK_USER) is a genuine approval gate. We deliberately do NOT pattern-match free text
        // — the old regex matched the mission objective and raw terminal output, firing
        // spurious gates and corrupting the run state. No `ask` → no gate.
        const isApprovalRequest = line.type === 'ask';
        if (isApprovalRequest && autonomy !== 'autonomous' && exploitationAllowed) {
          const clean = cleanAskSummary(line.text);
          await activity(orgId, engagementId, runId, 'hitl.request', 'gated', clean, {
            action: 'exploit',
            flow_id: flow.id,
            source: 'agent',
            summary: clean,
          });
          await svc.from('runs').update({ status: 'awaiting_approval' }).eq('id', runId);
          gated = true;
          break; // stop processing this batch; wait for the operator
        }
      }
      seen = logs.length;

      // Surface findings AS the agent discloses them (not only at run end): whenever a new
      // report/subtask completes, extract + persist any NEW findings incrementally.
      if (findingsDisclosed) {
        const added = await syncFindings({
          flowId: flow.id,
          orgId,
          engagementId,
          runId,
          targetHint: scope.find((s) => s.in_scope)?.value ?? null,
        }).catch(() => 0);
        if (added > 0)
          await activity(orgId, engagementId, runId, 'findings.sync', 'allowed', `${added} new finding(s) surfaced`, {
            flow_id: flow.id,
            count: added,
          });
      }

      // When the agent raises an approval gate it has drafted exploit proposals — distil them
      // into operator-selectable exploit_candidates for the Sessions page (PentAGI still executes).
      if (gated) {
        const cands = await syncExploitCandidates({
          flowId: flow.id,
          orgId,
          engagementId,
          runId,
          targetHint: scope.find((s) => s.in_scope)?.value ?? null,
        }).catch(() => 0);
        if (cands > 0)
          await activity(orgId, engagementId, runId, 'exploit.candidates', 'allowed', `${cands} exploit candidate(s) available`, {
            flow_id: flow.id,
            count: cands,
          });
      }

      if (gated) continue; // next loop sees awaiting_approval and waits for the operator
      if (['finished', 'failed', 'stopped'].includes(finalStatus.toLowerCase())) break;
    }

    // If the operator paused/stopped the run, leave its status as-is and do NOT map
    // findings or mark it complete — the flow + containers were torn down on purpose.
    const { data: ctlRow } = await svc.from('runs').select('status').eq('id', runId).maybeSingle();
    const ctlStatus = (ctlRow as { status?: string } | null)?.status;
    if (ctlStatus && OPERATOR_TERMINATED.includes(ctlStatus)) {
      // The Stop handler already tore the flow + containers down; do it again idempotently
      // in case that call raced or failed, so a sandbox is never left running.
      await stopFlow(flow.id).catch(() => {});
      await terminateFlowContainers(flow.id).catch(() => ({ removed: [] }));
      await activity(orgId, engagementId, runId, 'run.stopped', 'allowed', `operator ${ctlStatus}`, { flow_id: flow.id });
      return;
    }

    // Map PentAGI output → findings from the engine's structured task tree (partial is fine).
    await mapFlowFindings({
      flowId: flow.id,
      finalStatus,
      orgId,
      engagementId,
      runId,
      targetHint: scope.find((s) => s.in_scope)?.value ?? null,
    });

    // Only mark the run terminal when the ENGINE flow is actually terminal. If the poll
    // window elapsed while the flow is still running, detach without falsely completing —
    // otherwise the run would look done (and stop watching for its HITL gate).
    const terminal = ['finished', 'failed', 'stopped'].includes(finalStatus.toLowerCase());
    if (terminal) {
      await activity(orgId, engagementId, runId, 'run.complete', 'allowed', `flow ${flow.id} ${finalStatus}`, { flow_id: flow.id });
      await svc.from('runs').update({ status: finalStatus.toLowerCase() === 'failed' ? 'failed' : 'completed' }).eq('id', runId);
    } else {
      const { data: rc } = await svc.from('runs').select('status').eq('id', runId).maybeSingle();
      const cur = (rc as { status?: string } | null)?.status;
      if (cur && OPERATOR_TERMINATED.includes(cur)) {
        // operator already terminated it — nothing to do
      } else {
        // SAFEGUARD (token-drain prevention): the poll window elapsed but the engine flow is still
        // running. Do NOT leave it running unwatched — a detached flow keeps burning LLM tokens with
        // nobody watching and shows 'running' forever. Stop the flow, tear down its containers, and
        // mark the run stopped. Token usage is bounded to the watch window; re-dispatch to continue a
        // legitimately long assessment (or raise MAX_POLLS).
        await stopFlow(flow.id).catch(() => {});
        await terminateFlowContainers(flow.id).catch(() => ({ removed: [] }));
        await activity(orgId, engagementId, runId, 'run.detached', 'allowed', 'poll window elapsed — engine flow STOPPED to prevent token drain (re-dispatch to continue)', { flow_id: flow.id });
        await svc.from('runs').update({ status: 'stopped' }).eq('id', runId);
      }
    }
  } catch (e) {
    const msg = (e as Error).message;
    // Translate the common "engine not running" failure into an actionable message.
    const friendly = /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|socket hang up|engine request timeout|engine not configured/i.test(
      msg,
    )
      ? `PentAGI engine unreachable — is the container running? (docker start pentagi). Detail: ${msg}`
      : msg;
    await activity(orgId, engagementId, runId, 'run.error', 'blocked', friendly);
    await svc.from('runs').update({ status: 'failed' }).eq('id', runId);
  }
}

/**
 * Extract DISCRETE security findings from a flow's CURRENT output and persist the NEW ones
 * (deduped against findings already stored for the run). Safe to call REPEATEDLY during a
 * run — this is what surfaces vulnerabilities AS the agent discovers/reports them, instead
 * of waiting until the run ends. Never writes process-step spam or the summary placeholder.
 * Returns the number of NEW findings added on this pass.
 */
/** Load the org's active (firm-level) LLM settings, or null if none configured. */
async function loadLlmSettings(orgId: string): Promise<LlmSettings | null> {
  const { data: llmRows } = await svc
    .from('llm_settings')
    .select('*')
    .eq('org_id', orgId)
    .is('engagement_id', null)
    .limit(1);
  const llmRow = (llmRows ?? [])[0] as Record<string, unknown> | undefined;
  if (!llmRow) return null;
  const enabledCol = llmRow.enabled_providers as string[] | null | undefined;
  return {
    provider: llmRow.provider as LlmSettings['provider'],
    model: llmRow.model as string,
    embeddingModel: (llmRow.embedding_model as string) ?? null,
    mode: llmRow.mode as 'public' | 'private',
    baseUrl: (llmRow.base_url as string) ?? null,
    enabledProviders:
      Array.isArray(enabledCol) && enabledCol.length > 0 ? (enabledCol as LlmProviderId[]) : undefined,
    providerModels: (llmRow.provider_models as LlmSettings['providerModels']) ?? {},
    routingStrategy: (llmRow.routing_strategy as LlmSettings['routingStrategy']) ?? 'failover',
  };
}

interface ExtractedCandidate {
  label: string;
  target: string;
  rationale: string;
  approach: string;
  severity: (typeof SEVERITIES)[number];
}

/**
 * Distil the agent's approval-gated exploitation proposals into discrete, operator-selectable
 * exploit_candidates. Source = the agent's approval_requests file (read from the live sandbox)
 * plus its structured `ask` requests recorded for the run. These are the VALIDATED, exploitable
 * options the operator picks in the Sessions page; PentAGI (never RedCell) performs the exploit.
 * Dedup-aware. Returns the number of NEW candidates added.
 */
export async function syncExploitCandidates(opts: {
  flowId: string;
  orgId: string;
  engagementId: string;
  runId: string;
  targetHint: string | null;
}): Promise<number> {
  const { flowId, orgId, engagementId, runId, targetHint } = opts;
  const llm = await loadLlmSettings(orgId);
  if (!llm) return 0;
  const resolver = await loadOrgSecrets(orgId);

  // Corpus: the agent's approval-request artifacts (workspace file) + its structured asks.
  const workFiles = await readFlowWorkFiles(flowId).catch(() => '');
  const { data: asks } = await svc
    .from('audit_events')
    .select('subject')
    .eq('meta->>run_id', runId)
    .eq('action', 'hitl.request')
    .order('created_at', { ascending: false })
    .limit(20);
  const askText = (asks ?? []).map((a) => `- ${(a as { subject?: string }).subject ?? ''}`).join('\n');
  const corpus = `## AGENT APPROVAL REQUESTS (asks)\n${askText}\n\n## WORKSPACE FILES\n${workFiles.slice(0, 30000)}`;
  if (!askText.trim() && !workFiles.trim()) return 0;

  const { data: existing } = await svc
    .from('exploit_candidates')
    .select('label, target')
    .eq('engagement_id', engagementId);
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
  const keyOf = (label: string, target: string) => {
    const port = `${label} ${target}`.match(/\b(\d{2,5})\b/)?.[1] ?? '';
    return `${norm(label).slice(0, 24)}|${port}`;
  };
  const seen = new Set((existing ?? []).map((c) => keyOf((c as any).label ?? '', (c as any).target ?? '')));

  const system =
    'You read the approval-gated EXPLOITATION proposals an automated pentest agent has drafted, and ' +
    'output ONLY a JSON array of discrete exploit candidates. Each item: {"label","target","rationale",' +
    '"approach","severity"}. label = a short human title of the exploit (e.g. "MariaDB empty-password ' +
    'authentication"). target = the host or host:port it runs against. rationale = why it is exploitable ' +
    '(evidence-backed, one sentence). approach = tool-agnostic description of what will be attempted (NO ' +
    'specific commands). severity ∈ critical|high|medium|low|info. RULES: one item per distinct exploit; ' +
    'ONLY genuine exploitation actions the agent proposed for approval (login attempts, manager/upload, ' +
    'auth bypass, RCE, share access) — NEVER passive recon, scanning, or process steps; if none, return [].';
  let extracted: ExtractedCandidate[] = [];
  try {
    const res = await routeChat(
      llm,
      { system, messages: [{ role: 'user', content: `${corpus}\n\nReturn the JSON array.` }], maxTokens: 3000 },
      resolver,
    );
    const m = /\[[\s\S]*\]/.exec(res.text);
    extracted = m ? (JSON.parse(m[0]) as ExtractedCandidate[]) : [];
    if (!Array.isArray(extracted)) extracted = [];
  } catch {
    return 0;
  }

  let added = 0;
  for (const c of extracted) {
    const label = String(c?.label ?? '').trim();
    const target = String(c?.target ?? '').trim() || targetHint || '';
    if (!label || !target) continue;
    const key = keyOf(label, target);
    if (seen.has(key)) continue;
    seen.add(key);
    await svc.from('exploit_candidates').insert({
      org_id: orgId,
      engagement_id: engagementId,
      run_id: runId,
      target,
      label: label.slice(0, 200),
      rationale: c.rationale ? String(c.rationale).slice(0, 2000) : null,
      approach: c.approach ? String(c.approach).slice(0, 2000) : null,
      severity: (SEVERITIES as readonly string[]).includes(c.severity) ? c.severity : 'medium',
      status: 'proposed',
    });
    added += 1;
  }
  return added;
}

export async function syncFindings(opts: {
  flowId: string;
  orgId: string;
  engagementId: string;
  runId: string;
  targetHint: string | null;
}): Promise<number> {
  const { flowId, orgId, engagementId, runId, targetHint } = opts;
  const svc = serviceClient();
  const tasks = await getFlowTasks(flowId).catch(() => []);
  const reports = await getFlowReports(flowId).catch(() => []);

  const llm = await loadLlmSettings(orgId);
  if (!llm) return 0;
  const evidenceResolver = await loadOrgSecrets(orgId);

  const insertFinding = async (o: {
    title: string;
    severity: string;
    target: string | null;
    cve: string | null;
    raw: string;
    meta: Record<string, unknown>;
  }) => {
    const nist = await collectEvidence(
      { title: o.title, severity: o.severity as EvSeverity, target: o.target, cve: o.cve, raw: o.raw },
      llm,
      evidenceResolver,
    ).catch(() => null);
    await svc.from('findings').insert({
      org_id: orgId,
      engagement_id: engagementId,
      run_id: runId,
      title: o.title,
      severity: o.severity,
      status: 'open',
      target: nist?.system.target ?? o.target,
      cve: o.cve ?? nist?.vulnerability.cve ?? null,
      evidence: { ...o.meta, report: o.raw.slice(0, 8000), nist },
    });
  };

  const logs = await getFlowLogs(flowId).catch(() => []);
  const terminalSignal = logs
    .filter((l) => l.type === 'terminal')
    .map((l) => l.text)
    .filter((t) =>
      // Recon/vuln signal PLUS the agent's own findings-file content: when it writes or reads back
      // notes/*findings*.md / approval_requests.md / service inventories, or emits a structured
      // FINDING: block, those lines carry the real vulnerabilities — capture them too.
      /\bopen\b|\/tcp|\/udp|\bPORT\b|Server:|HTTP\/|<title|version|CVE-\d|sql|xss|idor|traversal|misconfig|expos|anonymous|default cred|weak|banner|certificate|TLS|cipher|FINDING:|SEVERITY:|findings?\.md|approval_request|service_inventory|vuln|vulnerab/i.test(
        t,
      ),
    )
    .slice(-260);
  const subtaskBodies = tasks.flatMap((t) =>
    (t.subtasks ?? [])
      .filter((st) => (st.result || '').trim().length >= 40)
      .map((st) => `### ${st.title}\n${(st.result || '').trim()}`),
  );
  // Belt-and-suspenders for agents that FILE their findings to disk instead of reporting
  // them inline: read the sandbox's own notes/shortlist/inventory/report files while the
  // container is alive, so the real vulnerabilities reach the extractor even when the
  // engine's report/task stream only carried process summaries. Read-only; '' if gone.
  const workFiles = await readFlowWorkFiles(flowId).catch(() => '');
  // Per-section budgets so no single verbose section starves the others. The workspace
  // files carry the agent's actual filed findings, so they get the largest guaranteed
  // slice and go FIRST — a huge process-log report can never truncate them out again.
  const corpus = [
    '## AGENT WORKSPACE FILES (notes / shortlist / inventory / report)',
    workFiles.slice(0, 30000),
    '## AGENT REPORTS',
    reports.join('\n\n').slice(0, 16000),
    '## SUBTASK RESULTS',
    subtaskBodies.join('\n\n').slice(0, 10000),
    '## TOOL / TERMINAL OUTPUT',
    terminalSignal.join('\n\n').slice(0, 8000),
  ].join('\n\n');

  // Dedup against findings ALREADY stored for this run so repeated incremental passes and
  // end-of-run passes never re-insert the same vulnerability. Two layers: (1) pass the
  // already-recorded findings to the extractor so it won't re-emit them even REWORDED, and
  // (2) a deterministic local key (service token + port) that collapses the near-duplicate
  // titles the LLM otherwise produces across passes ("MariaDB exposed" vs "MariaDB accessible").
  const norm = (t: string | null | undefined) => String(t ?? '').trim().toLowerCase();
  // Coarse "same issue" key = canonical service token + first port. Specific product names
  // are matched before generic ones (so "OWASP Juice Shop on 3000" and "HTTP on 3000" agree),
  // and synonyms collapse (smb↔samba, mysql↔mariadb, openssh↔ssh) so the LLM's per-pass
  // rewordings don't slip a duplicate past. Returns '|' when nothing keys — never dedups then.
  // Priority-by-presence (NOT regex leftmost-match, which would pick "http" over "juice shop"
  // in "HTTP service on 3000 identified as OWASP Juice Shop"): scan a most-specific-first list
  // and take the first token that appears anywhere. Synonyms already collapsed in the list.
  const SVC_TOKENS: [RegExp, string][] = [
    [/juice\s?shop/, 'juiceshop'], [/tomcat/, 'tomcat'], [/jenkins/, 'jenkins'], [/kibana/, 'kibana'],
    [/elastic/, 'elastic'], [/mariadb|mysql/, 'mariadb'], [/postgres/, 'postgres'], [/mongo/, 'mongo'],
    [/redis/, 'redis'], [/express/, 'express'], [/samba|smb/, 'samba'], [/openssh|ssh/, 'ssh'],
    [/rdp/, 'rdp'], [/ftp/, 'ftp'], [/https?/, 'http'],
  ];
  const dedupKey = (title: string, target: string | null): string => {
    const hay = `${title} ${target ?? ''}`.toLowerCase();
    const svcTok = SVC_TOKENS.find(([re]) => re.test(hay))?.[1] ?? '';
    const port = hay.match(/\b(\d{2,5})\/?(?:tcp|udp)?\b/)?.[1] ?? '';
    return `${svcTok}|${port}`;
  };
  const { data: existing } = await svc.from('findings').select('title, target').eq('run_id', runId);
  const existingList = (existing ?? []) as { title?: string; target?: string | null }[];
  const seen = new Set(existingList.map((f) => norm(f.title)));
  const seenKeys = new Set(
    existingList.map((f) => dedupKey(f.title ?? '', f.target ?? null)).filter((k) => k !== '|'),
  );

  const extracted = await extractFindings(llm, evidenceResolver, corpus, existingList);
  let added = 0;
  for (const f of extracted ?? []) {
    const title = String(f.title ?? '').trim();
    const tgt = f.target || targetHint;
    const key = dedupKey(title, tgt);
    if (!title || seen.has(norm(title)) || (key !== '|' && seenKeys.has(key))) continue;
    seen.add(norm(title));
    if (key !== '|') seenKeys.add(key);
    await insertFinding({
      title: title.slice(0, 200),
      severity: (SEVERITIES as readonly string[]).includes(f.severity) ? f.severity : 'info',
      target: tgt,
      cve: f.cve ?? null,
      raw: [f.description, f.evidence].filter(Boolean).join('\n\n') || title,
      meta: { flow_id: flowId, extracted: true },
    });
    added += 1;
  }
  return added;
}

/**
 * Final finding pass at run end: sync any remaining findings, then — only if the run STILL
 * has zero findings — record one honest summary so a run never silently yields nothing.
 * Exported so it can be re-run against a flow out-of-band. Returns total findings for the run.
 */
export async function mapFlowFindings(opts: {
  flowId: string;
  finalStatus: string;
  orgId: string;
  engagementId: string;
  runId: string;
  targetHint: string | null;
}): Promise<number> {
  const { flowId, finalStatus, orgId, engagementId, runId, targetHint } = opts;
  const svc = serviceClient();
  await syncFindings({ flowId, orgId, engagementId, runId, targetHint });

  const { count } = await svc.from('findings').select('id', { count: 'exact', head: true }).eq('run_id', runId);
  if ((count ?? 0) === 0) {
    const reports = await getFlowReports(flowId).catch(() => []);
    const summary = reports.slice(-1)[0] || `Flow ${flowId} finished (${finalStatus}).`;
    await svc.from('findings').insert({
      org_id: orgId,
      engagement_id: engagementId,
      run_id: runId,
      title: 'Assessment summary — no confirmed vulnerabilities extracted',
      severity: 'info',
      status: 'open',
      target: targetHint,
      cve: null,
      evidence: { flow_id: flowId, status: finalStatus, kind: 'summary', report: String(summary).slice(0, 8000) },
    });
  }
  const { count: total } = await svc.from('findings').select('id', { count: 'exact', head: true }).eq('run_id', runId);
  return total ?? 0;
}

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;

interface ExtractedFinding {
  title: string;
  severity: (typeof SEVERITIES)[number];
  target: string | null;
  cve: string | null;
  description: string;
  evidence: string;
}

/**
 * LLM extraction of discrete security findings from a flow's raw output. Strict prompt:
 * only real vulnerabilities/exposures/misconfigurations/successful exploits — never
 * workflow steps ("established workspace", "completed enumeration") or tool-failure notes.
 * Returns [] when nothing genuine is present; null on hard failure (caller summarizes).
 */
async function extractFindings(
  llm: LlmSettings,
  resolver: SecretResolver,
  corpus: string,
  alreadyRecorded: { title?: string; target?: string | null }[] = [],
): Promise<ExtractedFinding[] | null> {
  if (!corpus.trim()) return [];
  const priorBlock = alreadyRecorded.length
    ? '\n\nALREADY-RECORDED findings — do NOT return any of these again, even reworded, re-split, or ' +
      'at a different severity (only return genuinely NEW distinct issues not in this list):\n' +
      alreadyRecorded
        .slice(0, 60)
        .map((f) => `- ${String(f.title ?? '').trim()}${f.target ? ` @ ${f.target}` : ''}`)
        .join('\n')
    : '';
  const system =
    'You extract concrete SECURITY FINDINGS from the raw output of an automated penetration test ' +
    '(agent reports, task results, and tool output). Output ONLY a JSON array. Each item: ' +
    '{"title","severity","target","cve","description","evidence"}. severity ∈ ' +
    'critical|high|medium|low|info and reflects real security impact. target is a host:port or URL. ' +
    'STRICT RULES: (1) A finding is any real security issue — a vulnerability, an exposed/unauthenticated ' +
    'service (e.g. a database reachable without auth, anonymous SMB/FTP, an exposed admin/management ' +
    'interface), a weak/default configuration, a service running a version with known CVEs, missing ' +
    'security controls (auth, TLS), information disclosure, OR a successful exploit. DETECTION-LEVEL ' +
    'findings COUNT even when the issue was not actively exploited — capture them and set severity by ' +
    'real-world impact. The agent may present findings in structured blocks ("FINDING:/SEVERITY:/TARGET:/' +
    'CVE:/STATUS:/EVIDENCE:") or in prose or in note-file dumps — extract from ALL of these. It is NEVER a ' +
    'workflow/process step (e.g. "established workspace", "completed enumeration", "drafted report") and ' +
    'NEVER a tool-failure or "could not run" note. (2) Deduplicate: one item per distinct issue. (3) Base ' +
    'everything strictly on the provided evidence — do not invent services, versions, or vulnerabilities. ' +
    '(4) If there are genuinely NO security issues in the evidence, return exactly []. Keep evidence to the ' +
    'specific supporting lines.';
  try {
    const res = await routeChat(
      llm,
      {
        system,
        messages: [
          {
            role: 'user',
            content: `Engagement raw output:\n\n${corpus}${priorBlock}\n\nReturn the JSON array of findings.`,
          },
        ],
        maxTokens: 4096,
      },
      resolver,
    );
    const match = /\[[\s\S]*\]/.exec(res.text);
    if (!match) return [];
    const parsed = JSON.parse(match[0]) as ExtractedFinding[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((f) => f && typeof f.title === 'string' && f.title.trim())
      .map((f) => ({
        title: String(f.title).trim(),
        severity: (SEVERITIES as readonly string[]).includes(f.severity) ? f.severity : ('info' as const),
        target: f.target ? String(f.target).slice(0, 200) : null,
        cve: f.cve ? String(f.cve) : null,
        description: f.description ? String(f.description) : '',
        evidence: f.evidence ? String(f.evidence) : '',
      }));
  } catch {
    return null; // hard failure → caller writes a summary finding
  }
}

// ── Exploit-session helpers (used by the Sessions layer; PentAGI is the executor) ──────────

/** Pick the model provider to hand the engine: the org's active provider if enabled, else the
 * first enabled one (toggles are absolute — never dispatch to a disabled provider). */
async function pickProvider(orgId: string): Promise<string> {
  const { data: rows } = await svc
    .from('llm_settings')
    .select('provider, enabled_providers')
    .eq('org_id', orgId)
    .is('engagement_id', null)
    .limit(1);
  const row = (rows ?? [])[0] as { provider?: string; enabled_providers?: string[] } | undefined;
  const enabled =
    Array.isArray(row?.enabled_providers) && row!.enabled_providers!.length
      ? (row!.enabled_providers as LlmProviderId[])
      : ALL_PROVIDER_IDS;
  const active = (row?.provider as LlmProviderId) ?? 'anthropic';
  const chosen = enabled.includes(active) ? active : enabled[0] ?? 'anthropic';
  return toModelProvider(chosen);
}

export interface ExploitCandidateInput {
  label: string;
  target: string;
  approach?: string | null;
  rationale?: string | null;
}

/** Mission for an operator-approved, single-vulnerability exploitation session. The operator's
 * selection IS the HITL approval, so this mission grants exploitation of exactly one candidate,
 * asks the agent to establish a foothold, then WAIT for relayed operator commands. */
function buildExploitMission(candidate: ExploitCandidateInput, scope: ScopeEntry[]): string {
  const inScope = scope.filter((s) => s.in_scope).map((s) => s.value);
  const outScope = scope.filter((s) => !s.in_scope).map((s) => s.value);
  return (
    'AUTHORIZED PENETRATION TEST — OPERATOR-APPROVED EXPLOITATION SESSION.\n' +
    `IN-SCOPE (only these may be touched): ${inScope.join(', ')}.` +
    (outScope.length ? ` OUT OF SCOPE (never touch): ${outScope.join(', ')}.` : '') +
    '\n\nThe operator has APPROVED exploitation of this ONE specific, validated vulnerability:\n' +
    `- Vulnerability: ${candidate.label}\n- Target: ${candidate.target}\n` +
    (candidate.approach ? `- Approach: ${candidate.approach}\n` : '') +
    (candidate.rationale ? `- Rationale: ${candidate.rationale}\n` : '') +
    '\nProceed NOW. Exploit this vulnerability using whichever tool/framework is most appropriate ' +
    '(you decide — e.g. Metasploit, sqlmap, hydra, smbclient, or manual). Validate success and capture ' +
    'full evidence. Then ESTABLISH AN INTERACTIVE FOOTHOLD (a shell or session) on the target and KEEP ' +
    'IT OPEN. Once the foothold is established, WAIT for operator instructions delivered to you as user ' +
    'input; for each one, run it in the established session and return the raw output. Do NOT take ' +
    'destructive, production-impacting, or persistence actions, and never touch anything out of scope.'
  );
}

/** Dispatch a PentAGI flow that exploits one approved candidate and hands over a shell. Returns
 * the engine flow id to bind to the session. PentAGI performs all execution. */
export async function dispatchExploitFlow(opts: {
  orgId: string;
  scope: ScopeEntry[];
  candidate: ExploitCandidateInput;
}): Promise<string> {
  const provider = await pickProvider(opts.orgId);
  const mission = buildExploitMission(opts.candidate, opts.scope);
  const flow = await createFlow(provider, mission);
  return flow.id;
}

/** Relay one operator command into a bound PentAGI flow and return the agent's resulting output.
 * Turn-based (the agent mediates the sandbox shell): deliver the input, then wait a bounded time
 * for new terminal/report output and return it. */
export async function relayToFlow(engineRef: string, command: string): Promise<string> {
  const before = (await getFlowLogs(engineRef).catch(() => [])).length;
  await putUserInput(engineRef, command);
  const deadline = Date.now() + 24_000;
  let fresh: EngineLogLine[] = [];
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const logs = await getFlowLogs(engineRef).catch(() => [] as EngineLogLine[]);
    if (logs.length > before) {
      // Let a batch accumulate, then return it.
      await new Promise((r) => setTimeout(r, 2500));
      const logs2 = await getFlowLogs(engineRef).catch(() => logs);
      fresh = logs2.slice(before);
      break;
    }
  }
  const out = fresh
    .filter((l) => l.type === 'terminal' || l.type === 'report' || l.type === 'thoughts')
    .map((l) => l.text)
    .join('\n')
    .trim();
  return (
    out ||
    'Relayed to the PentAGI session — the agent is processing. Output will continue to stream into the run activity.'
  );
}

