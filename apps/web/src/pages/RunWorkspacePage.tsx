import { Link, useParams, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  SeverityChip,
  StatusPill,
  RUN_STATUS_TONE,
  type PillTone,
  type SeverityLevel,
} from '@redcell/design-system';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { normalizeActivity, normalizeFindingTitle } from '@redcell/orchestration';
import { controlRun, gateRun, getRun, getRunTasks, sendRunInput } from '../lib/runs.ts';

const SEV_ORDER: SeverityLevel[] = ['critical', 'high', 'medium', 'low', 'info'];

/**
 * Run workspace (the reframed chat) — Activity | Findings. A pending HITL gate
 * renders as an inline blocking approval card (below), never as a chat message.
 * Polls while the run is active.
 */
export function RunWorkspacePage() {
  const { engagementId, runId } = useParams({ strict: false }) as {
    engagementId: string;
    runId: string;
  };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canApprove = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const q = useQuery({
    queryKey: ['run', activeOrgId, runId],
    queryFn: () => getRun(activeOrgId!, runId),
    enabled: !!activeOrgId,
    refetchInterval: (query) => {
      const status = query.state.data?.run.status;
      return ['completed', 'failed', 'cancelled', 'paused', 'stopped'].includes(status ?? '') ? false : 2000;
    },
  });

  const tasks = useQuery({
    queryKey: ['run-tasks', activeOrgId, runId],
    queryFn: () => getRunTasks(activeOrgId!, runId),
    enabled: !!activeOrgId,
    select: (r) => r.tasks,
    // Poll fast while the assessment is live so the progress view feels real-time.
    refetchInterval: () => {
      const s = q.data?.run.status;
      return s && ['queued', 'running', 'awaiting_approval', 'rescheduling'].includes(s) ? 4000 : false;
    },
  });

  const [grant, setGrant] = useState('ALL');
  const gate = useMutation({
    mutationFn: (decision: 'approve' | 'deny') =>
      gateRun(activeOrgId!, runId, decision, decision === 'approve' ? grant : null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['run', activeOrgId, runId] }),
  });
  const control = useMutation({
    mutationFn: (action: 'pause' | 'stop') => controlRun(activeOrgId!, runId, action),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['run', activeOrgId, runId] }),
  });
  const [opInput, setOpInput] = useState('');
  const [opHint, setOpHint] = useState<string | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const termRef = useRef<HTMLDivElement | null>(null);
  const sendInput = useMutation({
    mutationFn: (input: string) => sendRunInput(activeOrgId!, runId, input),
    onSuccess: (r) => {
      setOpInput('');
      setOpHint(
        r.delivery === 'delivered'
          ? 'Delivered to the agents.'
          : 'Queued — the agents will pick this up at their next step.',
      );
      qc.invalidateQueries({ queryKey: ['run', activeOrgId, runId] });
    },
  });

  // Auto-scroll the live terminal drawer to the newest line as output streams in.
  const activityLen = q.data?.activity.length ?? 0;
  useEffect(() => {
    if (termOpen && termRef.current) termRef.current.scrollTop = termRef.current.scrollHeight;
  }, [termOpen, activityLen]);

  if (q.isLoading) return <div className="empty">Loading run…</div>;
  if (!q.data) return <div className="empty">Run not found.</div>;
  const { run, findings, activity } = q.data;
  const gateReq =
    run.status === 'awaiting_approval'
      ? [...activity].reverse().find((a) => a.action === 'hitl.request')
      : undefined;

  const counts = SEV_ORDER.reduce<Record<string, number>>((acc, s) => {
    acc[s] = findings.filter((f) => f.severity === s).length;
    return acc;
  }, {});
  const sorted = [...findings].sort(
    (a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity),
  );

  // Live progress across the engine's plan — where in the process the assessment is.
  const subtasks = (tasks.data ?? []).flatMap((t) => t.subtasks ?? []);
  const totalSteps = subtasks.length;
  const doneSteps = subtasks.filter((s) => s.status?.toLowerCase() === 'finished').length;
  const currentStep = subtasks.find((s) => s.status?.toLowerCase() === 'running');
  const pct = totalSteps ? Math.round((doneSteps / totalSteps) * 100) : 0;
  const isActive = ['queued', 'running', 'awaiting_approval', 'rescheduling'].includes(run.status);

  // Live engine terminal feed = the raw output the engine streamed (all engine.* events).
  const engineLines = activity.filter((a) => a.action.startsWith('engine.'));
  // Output-liveness: time since the engine last emitted anything. A working scan streams
  // output; prolonged silence while running (not paused for approval) may mean a stuck tool.
  const lastAt = activity.length ? new Date(activity[activity.length - 1]!.created_at).getTime() : 0;
  const secsIdle = lastAt ? Math.round((Date.now() - lastAt) / 1000) : 0;
  const maybeStalled = run.status === 'running' && secsIdle > 8 * 60;

  return (
    <div className="page">
      <div style={{ marginBottom: 16 }}>
        <Link
          to="/engagements/$engagementId/runs"
          params={{ engagementId }}
          style={{ color: 'var(--muted)', textDecoration: 'none', fontSize: 13 }}
        >
          ‹ Runs
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>{run.objective}</h1>
          <StatusPill tone={(RUN_STATUS_TONE[run.status] ?? 'muted') as PillTone}>
            {run.status}
          </StatusPill>
          <button
            type="button"
            onClick={() => setTermOpen((o) => !o)}
            aria-expanded={termOpen}
            title="Watch the live engine terminal output"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              borderRadius: 8,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              color: maybeStalled ? 'var(--warning)' : 'var(--text-2)',
            }}
          >
            <span style={{ transform: termOpen ? 'rotate(90deg)' : 'none', transition: 'transform 120ms', display: 'inline-block' }}>▸</span>
            Live terminal
            {maybeStalled && <span> · idle {Math.floor(secsIdle / 60)}m</span>}
          </button>
          <span style={{ flex: 1 }} />
          {isActive && canApprove && (
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                size="sm"
                type="button"
                disabled={control.isPending}
                onClick={() => {
                  if (window.confirm('Pause this run?\n\nThe engine flow is stopped and its sandbox containers are terminated. Pausing is not natively resumable — re-dispatch to run again.'))
                    control.mutate('pause');
                }}
              >
                {control.isPending ? 'Working…' : 'Pause'}
              </Button>
              <Button
                variant="danger"
                size="sm"
                type="button"
                disabled={control.isPending}
                onClick={() => {
                  if (window.confirm('Stop this run?\n\nThe engine flow is cancelled and all of its sandbox containers are terminated. This cannot be resumed.'))
                    control.mutate('stop');
                }}
              >
                Stop
              </Button>
            </div>
          )}
        </div>
        {control.data && (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--muted)' }}>
            Run {control.data.status}
            {control.data.containersRemoved.length > 0
              ? ` · ${control.data.containersRemoved.length} sandbox container${control.data.containersRemoved.length === 1 ? '' : 's'} terminated (${control.data.containersRemoved.join(', ')})`
              : control.data.teardownError
                ? ` · teardown error: ${control.data.teardownError}`
                : control.data.flowId
                  ? ' · no live sandbox container found to terminate'
                  : ' · sandbox still provisioning — it will be torn down as soon as it comes up'}
          </div>
        )}
        {control.isError && <div className="auth-err" style={{ marginTop: 8 }}>{(control.error as Error).message}</div>}
      </div>

      {/* Output-liveness warning — prolonged silence while running may mean a stuck tool. */}
      {maybeStalled && (
        <div
          className="rc-stat"
          style={{
            marginBottom: 12,
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            borderColor: 'color-mix(in srgb, var(--warning) 45%, transparent)',
            background: 'color-mix(in srgb, var(--warning) 7%, transparent)',
          }}
        >
          <span style={{ fontSize: 16 }}>⚠</span>
          <div style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
            No engine output for <b>{Math.floor(secsIdle / 60)}m {secsIdle % 60}s</b> while the run is active —
            a tool may be stuck. Open the live terminal to check; if it's frozen you can Stop the run.
          </div>
        </div>
      )}

      {/* Live engine terminal drawer — the raw tool output PentAGI is streaming, in real time. */}
      {termOpen && (
        <div style={{ marginBottom: 14, border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              background: 'var(--surface-2)',
              borderBottom: '1px solid var(--border-soft)',
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-2)',
            }}
          >
            <span>Live engine terminal</span>
            <StatusPill tone={isActive ? 'success' : 'muted'} dot={isActive}>
              {isActive ? 'streaming' : 'ended'}
            </StatusPill>
            <span style={{ flex: 1 }} />
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)' }}>
              {engineLines.length} lines · last {secsIdle}s ago
            </span>
          </div>
          <div
            ref={termRef}
            style={{
              maxHeight: 340,
              overflowY: 'auto',
              background: '#0b0e14',
              color: '#c9d1d9',
              fontFamily: 'var(--mono)',
              fontSize: 11.5,
              lineHeight: 1.55,
              padding: '10px 12px',
            }}
          >
            {engineLines.length === 0 ? (
              <div style={{ color: '#6b7280' }}>Waiting for engine output…</div>
            ) : (
              engineLines.map((l) => (
                <div key={l.id} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  <span style={{ color: '#4b5563' }}>{new Date(l.created_at).toLocaleTimeString()} </span>
                  <span
                    style={{
                      color:
                        l.action === 'engine.terminal'
                          ? '#7ee787'
                          : l.action === 'engine.thoughts'
                            ? '#79c0ff'
                            : '#d2a8ff',
                    }}
                  >
                    {l.action.replace('engine.', '')}
                  </span>
                  <span style={{ color: '#8b949e' }}> ▸ </span>
                  {l.subject}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Live progress — real-time "where in the process is the assessment" */}
      {isActive && (
        <div className="rc-stat" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span className="rc-live-dot" />
            <b style={{ fontSize: 13.5, color: 'var(--head)' }}>Assessment in progress</b>
            <span style={{ flex: 1 }} />
            <span className="rc-mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
              {totalSteps ? `${doneSteps} / ${totalSteps} steps · ${pct}%` : 'planning…'}
            </span>
          </div>
          <div className="rc-progressbar">
            <i style={{ width: `${run.status === 'awaiting_approval' ? Math.max(pct, 4) : pct}%` }} />
          </div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--text-2)' }}>
            {run.status === 'awaiting_approval' ? (
              <span style={{ color: 'var(--warning)', fontWeight: 600 }}>
                ⏸ Paused — awaiting your approval to proceed with exploitation.
              </span>
            ) : currentStep ? (
              <>
                Currently: <b style={{ color: 'var(--head)' }}>{currentStep.title}</b>
              </>
            ) : (
              'Starting the assessment…'
            )}
          </div>
        </div>
      )}

      {/* HITL gate — inline blocking card (not a chat message) */}
      {gateReq && (
        <div
          style={{
            border: '1px solid color-mix(in srgb, var(--warning) 45%, transparent)',
            background: 'color-mix(in srgb, var(--warning) 9%, transparent)',
            borderRadius: 10,
            padding: 16,
            marginBottom: 16,
          }}
        >
          <div
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--warning)',
              fontWeight: 700,
              marginBottom: 6,
            }}
          >
            ⚠ Human approval required
          </div>
          <div style={{ fontSize: 13.5, color: 'var(--text)', marginBottom: 4 }}>
            {(gateReq.meta?.summary as string) ??
              'A gated action requires approval before it runs.'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)', marginBottom: 12 }}>
            action: {String(gateReq.meta?.action)} · target: {gateReq.subject}
          </div>
          {canApprove ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
                grant:
                <input
                  value={grant}
                  onChange={(e) => setGrant(e.target.value)}
                  aria-label="Approval grant — which actions to authorize"
                  placeholder="ALL"
                  style={{
                    width: 130,
                    fontFamily: 'var(--mono)',
                    fontSize: 12.5,
                    padding: '5px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'var(--bg)',
                    color: 'var(--text)',
                  }}
                />
              </label>
              <Button
                variant="primary"
                size="sm"
                onClick={() => gate.mutate('approve')}
                disabled={gate.isPending}
              >
                Approve &amp; run
              </Button>
              <Button size="sm" onClick={() => gate.mutate('deny')} disabled={gate.isPending}>
                Deny
              </Button>
              <span style={{ fontSize: 11.5, color: 'var(--muted)', flexBasis: '100%' }}>
                Grants ALL requested actions by default. If the agent asked you to choose (e.g.
                “A”, “A,B”), enter that selection.
              </span>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Awaiting an owner/admin/lead to approve.
            </div>
          )}
        </div>
      )}

      {/* Take-control offer — after a successful exploit / returned session (prototype step 5) */}
      {(() => {
        const exploited = findings.some(
          (f) =>
            (f.evidence as { nist?: { exploitation?: { succeeded?: boolean } } })?.nist?.exploitation
              ?.succeeded === true,
        );
        if (!exploited) return null;
        return (
          <div
            className="rc-stat"
            style={{
              marginBottom: 14,
              borderColor: 'color-mix(in srgb, var(--success) 45%, transparent)',
              background: 'color-mix(in srgb, var(--success) 8%, transparent)',
            }}
          >
            <div style={{ fontSize: 13.5, color: 'var(--head)', fontWeight: 600, marginBottom: 4 }}>
              ✓ Exploitation succeeded — access established
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-2)', marginBottom: 12 }}>
              A vulnerability was confirmed and exploited. Take control of the session to drive it
              yourself, or let the agents continue post‑exploitation (evidence‑only, bounded).
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  navigate({ to: '/engagements/$engagementId/sessions', params: { engagementId } })
                }
              >
                Take control (operator session)
              </Button>
              {canApprove && (
                <Button
                  size="sm"
                  disabled={sendInput.isPending}
                  onClick={() =>
                    sendInput.mutate(
                      'Continue post-exploitation autonomously — evidence-only, no destructive or persistence actions, record all evidence.',
                    )
                  }
                >
                  Let the agents continue post‑exploitation
                </Button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Engine/config errors — a failed run for a non-scope reason (e.g. provider not
          configured, engine unreachable). Distinct from a scope block so the two are never
          confused. */}
      {(() => {
        const errors = activity.filter((a) => a.action === 'run.error');
        if (errors.length === 0) return null;
        const last = errors[errors.length - 1];
        return (
          <div
            className="rc-stat"
            style={{
              marginBottom: 14,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              borderColor: 'color-mix(in srgb, var(--danger) 40%, transparent)',
              background: 'color-mix(in srgb, var(--danger) 6%, transparent)',
            }}
          >
            <span style={{ fontSize: 18 }}>⛔</span>
            <div style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
              <b style={{ color: 'var(--danger)' }}>Run error</b> — the assessment stopped before
              completing. This is a configuration/engine issue, not a scope violation.
              <div style={{ marginTop: 4, fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--muted)' }}>
                {String(last?.subject ?? '').slice(0, 400)}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Egress guard — the cage's software-layer enforcement, made visible. Counts ONLY
          genuine scope/egress enforcement (an action refused because a target was out of
          scope), never generic run errors or dispatch-gate/compliance blocks. */}
      {(() => {
        const SCOPE_BLOCK_ACTIONS = new Set(['scope.block', 'egress.block', 'exploit.block']);
        const blocked = activity.filter(
          (a) => a.decision === 'blocked' && SCOPE_BLOCK_ACTIONS.has(a.action),
        ).length;
        return (
          <div
            className="rc-stat"
            style={{
              marginBottom: 14,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              borderColor: blocked > 0 ? 'color-mix(in srgb, var(--danger) 40%, transparent)' : undefined,
            }}
          >
            <span style={{ fontSize: 18 }}>🛡️</span>
            <div style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
              {blocked > 0 ? (
                <><b style={{ color: 'var(--danger)' }}>{blocked}</b> out-of-scope action{blocked > 1 ? 's' : ''} blocked · scope enforced by the policy engine.</>
              ) : (
                <>No out-of-scope actions attempted · all activity stayed within the authorized scope.</>
              )}
            </div>
          </div>
        );
      })()}

      {/* Task tree — the engine's structured plan (empty on the interim path) */}
      {(tasks.data ?? []).length > 0 && (
        <div className="rc-stat" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 13.5, color: 'var(--head)' }}>Task tree</h3>
          <div style={{ display: 'grid', gap: 4 }}>
            {(tasks.data ?? []).map((t) => (
              <div key={t.id}>
                <TaskNode title={t.title} status={t.status} />
                {(t.subtasks ?? []).map((s, i) => (
                  <TaskNode key={i} title={s.title} status={s.status} sub />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 16, alignItems: 'start' }}>
        {/* Activity / reasoning stream */}
        <div className="rc-stat">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 13.5, color: 'var(--head)' }}>Activity</h3>
            {isActive && (
              <>
                <span className="rc-live-dot" style={{ width: 7, height: 7 }} />
                <span style={{ fontSize: 10.5, color: 'var(--success)', fontWeight: 600, letterSpacing: '0.04em' }}>LIVE</span>
              </>
            )}
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>{activity.length} events</span>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {activity.length === 0 && (
              <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>Waiting for the run to start…</div>
            )}
            {activity.map((a) => {
              // Hide the tools: show a capability label + tool-free detail, never raw commands.
              const n = normalizeActivity({ action: a.action, subject: a.subject, decision: a.decision });
              return (
                <div
                  key={a.id}
                  style={{
                    display: 'flex',
                    gap: 8,
                    fontSize: 12.5,
                    padding: '7px 0',
                    borderTop: '1px solid var(--border-soft)',
                  }}
                >
                  <span
                    style={{
                      fontSize: 12.5,
                      color:
                        n.decision === 'blocked'
                          ? 'var(--danger)'
                          : n.decision === 'gated'
                            ? 'var(--warning)'
                            : 'var(--head)',
                      minWidth: 168,
                      fontWeight: 600,
                    }}
                  >
                    {n.label}
                  </span>
                  <span style={{ flex: 1, color: 'var(--text-2)' }}>
                    {n.detail}
                    {n.decision === 'blocked' && <b style={{ color: 'var(--danger)' }}> — blocked</b>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Findings feed */}
        <div className="rc-stat">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 13.5, color: 'var(--head)' }}>
              Findings ({findings.length})
            </h3>
            <span style={{ flex: 1 }} />
            {SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => (
              <span key={s} style={{ fontSize: 11 }}>
                <SeverityChip level={s} /> {counts[s] ?? 0}
              </span>
            ))}
          </div>
          {findings.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>
              No findings yet — recon in progress.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {sorted.map((f) => (
                <div
                  key={f.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 12,
                    background: 'var(--surface)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <SeverityChip level={f.severity} />
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{normalizeFindingTitle(f.title)}</span>
                  </div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--muted)' }}>
                    {f.target}
                    {f.cve ? ` · ${f.cve}` : ''}
                  </div>
                  {Object.keys(f.evidence ?? {}).length > 0 && (
                    <pre
                      style={{
                        margin: '8px 0 0',
                        fontSize: 11,
                        color: 'var(--text-2)',
                        background: 'var(--surface-2)',
                        borderRadius: 6,
                        padding: '8px 10px',
                        overflowX: 'auto',
                      }}
                    >
                      {JSON.stringify(f.evidence, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Operator input — drive the running engine flow / interact with the exploited host */}
      {['queued', 'running', 'awaiting_approval', 'rescheduling'].includes(run.status) &&
        canApprove && (
          <div style={{ marginTop: 14 }}>
            <form
              className="rc-terminput"
              onSubmit={(e) => {
                e.preventDefault();
                if (opInput.trim()) {
                  setOpHint(null);
                  sendInput.mutate(opInput.trim());
                }
              }}
            >
              <span className="pr">operator ›</span>
              <input
                value={opInput}
                onChange={(e) => setOpInput(e.target.value)}
                placeholder="send an instruction to the agents / interact with the exploited host…"
                aria-label="operator input"
                disabled={sendInput.isPending}
              />
            </form>
            {(sendInput.isPending || opHint || sendInput.isError) && (
              <div
                style={{ marginTop: 6, fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}
                role="status"
              >
                {sendInput.isPending
                  ? 'Sending to the live flow…'
                  : sendInput.isError
                    ? `Error: ${(sendInput.error as Error).message}`
                    : opHint}
              </div>
            )}
          </div>
        )}
    </div>
  );
}

function TaskNode({ title, status, sub }: { title: string; status: string; sub?: boolean }) {
  const s = status?.toLowerCase();
  const color = s === 'finished' ? 'var(--success)' : s === 'running' ? 'var(--accent)' : 'var(--muted)';
  const glyph = s === 'finished' ? '✓' : s === 'running' ? '◐' : '○';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 0',
        paddingLeft: sub ? 22 : 0,
        fontSize: sub ? 12 : 12.5,
      }}
    >
      <span style={{ color, fontFamily: 'var(--mono)', fontSize: 11 }}>{glyph}</span>
      <span style={{ color: sub ? 'var(--text-2)' : 'var(--head)', fontWeight: sub ? 400 : 600 }}>{title}</span>
      {s === 'running' && <span style={{ fontSize: 10, color: 'var(--accent)', fontFamily: 'var(--mono)' }}>running</span>}
    </div>
  );
}
