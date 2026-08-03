import { useState, type FormEvent } from 'react';
import { useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getAuthorization, getEngagement, listScopeTargets } from '../lib/queries.ts';
import {
  closeSession,
  gateCommand,
  getCatalog,
  getSession,
  listExploitCandidates,
  listSessions,
  openSession,
  submitCommand,
} from '../lib/sessions.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';

export function SessionsPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const role = memberships.find((m) => m.org_id === activeOrgId)?.role ?? '';
  const canOperate = ['owner', 'admin', 'lead', 'operator'].includes(role);
  const canApprove = ['owner', 'admin', 'lead'].includes(role);

  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [candidateId, setCandidateId] = useState('');

  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const scope = useQuery({
    queryKey: ['scope', engagementId],
    queryFn: () => listScopeTargets(engagementId),
  });
  const sessions = useQuery({
    queryKey: ['sessions', activeOrgId, engagementId],
    queryFn: () => listSessions(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    refetchInterval: 5000,
  });
  const candidates = useQuery({
    queryKey: ['exploit-candidates', activeOrgId, engagementId],
    queryFn: () => listExploitCandidates(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    refetchInterval: 8000,
    select: (r) => r.candidates,
  });

  const open = useMutation({
    mutationFn: () => openSession(activeOrgId!, engagementId, target.trim(), 'pentagi', candidateId || null),
    onSuccess: (r) => {
      setSelected(r.sessionId);
      setTarget('');
      setCandidateId('');
      qc.invalidateQueries({ queryKey: ['sessions', activeOrgId, engagementId] });
      qc.invalidateQueries({ queryKey: ['exploit-candidates', activeOrgId, engagementId] });
    },
  });

  if (eng.isLoading) return <div className="empty">Loading…</div>;
  if (!eng.data) return <div className="empty">Engagement not found.</div>;

  const inScope = (scope.data ?? []).filter((s) => s.in_scope);

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data.name}
        auth={auth.data ?? null}
        activeTab="sessions"
        engagementId={engagementId}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16, alignItems: 'start' }}>
        {/* Session list + open */}
        <div style={{ display: 'grid', gap: 12 }}>
          {canOperate && (
            <form
              className="rc-stat"
              style={{ display: 'grid', gap: 8 }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (target.trim()) open.mutate();
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>Open session</div>
              <select
                className="orgswitch"
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setCandidateId(''); // reset vuln choice when target changes
                }}
                required
              >
                <option value="">In-scope target…</option>
                {inScope.map((s) => (
                  <option key={s.id} value={s.value.replace(/\/\d+$/, '').replace(/^https?:\/\//, '')}>
                    {s.value}
                  </option>
                ))}
              </select>
              {(() => {
                const hostOf = (v: string) =>
                  v.replace(/^https?:\/\//, '').split('/')[0]!.split(':')[0]!;
                const forTarget = (candidates.data ?? []).filter(
                  (c) => !target || hostOf(c.target) === hostOf(target),
                );
                return (
                  <>
                    <select
                      className="orgswitch"
                      value={candidateId}
                      onChange={(e) => setCandidateId(e.target.value)}
                    >
                      <option value="">
                        {forTarget.length
                          ? 'Validated vulnerability to exploit…'
                          : 'No exploit candidates yet (interactive session)'}
                      </option>
                      {forTarget.map((c) => (
                        <option key={c.id} value={c.id}>
                          [{c.severity.toUpperCase()}] {c.label} — {c.target}
                        </option>
                      ))}
                    </select>
                    <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.4 }}>
                      PentAGI performs the exploitation and opens the shell. Selecting a vulnerability
                      is your approval to exploit it.
                    </div>
                  </>
                );
              })()}
              <Button variant="primary" size="sm" type="submit" disabled={open.isPending}>
                {open.isPending ? 'Opening…' : candidateId ? 'Exploit & open shell' : 'Open session'}
              </Button>
              {open.isError && <div className="auth-err">{(open.error as Error).message}</div>}
            </form>
          )}

          <div className="rc-stat" style={{ padding: 0 }}>
            {(sessions.data?.sessions.length ?? 0) === 0 ? (
              <div style={{ padding: 14, color: 'var(--muted)', fontSize: 12.5 }}>No sessions.</div>
            ) : (
              sessions.data!.sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelected(s.id)}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '11px 13px',
                    borderTop: '1px solid var(--border-soft)',
                    background: selected === s.id ? 'var(--accent-wash)' : 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'inherit',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 13, fontFamily: 'var(--mono)' }}>{s.target}</span>
                    <StatusPill tone={s.status === 'active' ? 'success' : 'muted'}>{s.status}</StatusPill>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)', marginTop: 3 }}>
                    {s.broker}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Operator console */}
        {selected ? (
          <OperatorConsole orgId={activeOrgId!} sessionId={selected} canOperate={canOperate} canApprove={canApprove} />
        ) : (
          <EmptyState title="No session selected">
            Open a governed session against an in-scope target. Every operator command is
            scope-checked, tool-class-constrained, and audited; persistence stays off.
          </EmptyState>
        )}
      </div>
    </div>
  );
}

function OperatorConsole({
  orgId,
  sessionId,
  canOperate,
  canApprove,
}: {
  orgId: string;
  sessionId: string;
  canOperate: boolean;
  canApprove: boolean;
}) {
  const qc = useQueryClient();
  const [input, setInput] = useState('');
  const [showHelp, setShowHelp] = useState(false);

  const q = useQuery({
    queryKey: ['session', orgId, sessionId],
    queryFn: () => getSession(orgId, sessionId),
    refetchInterval: 3000,
  });
  const catalog = useQuery({ queryKey: ['session-catalog'], queryFn: getCatalog });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['session', orgId, sessionId] });

  const submit = useMutation({
    mutationFn: (command: string) => submitCommand(orgId, sessionId, command),
    onSuccess: () => {
      setInput('');
      invalidate();
    },
  });
  const gate = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'deny' }) => gateCommand(orgId, v.id, v.decision),
    onSuccess: invalidate,
  });
  const close = useMutation({ mutationFn: () => closeSession(orgId, sessionId), onSuccess: invalidate });

  if (q.isLoading) return <div className="empty">Loading session…</div>;
  if (!q.data) return <div className="empty">Session not found.</div>;
  const { session, commands } = q.data;

  return (
    <div className="rc-stat">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <b style={{ fontFamily: 'var(--mono)', fontSize: 13 }}>{session.target}</b>
        <StatusPill tone={session.status === 'active' ? 'success' : 'muted'}>{session.status}</StatusPill>
        <span className="ctrlbadge">MANUAL CONTROL</span>
        <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>broker: {session.broker}</span>
        <span style={{ flex: 1 }} />
        <button className="btn-link" style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 12, cursor: 'pointer' }} onClick={() => setShowHelp((v) => !v)}>
          {showHelp ? 'hide' : 'modules'}
        </button>
        {session.status === 'active' && canOperate && (
          <Button size="sm" onClick={() => close.mutate()} disabled={close.isPending}>
            Close
          </Button>
        )}
      </div>

      {showHelp && (
        <div style={{ marginBottom: 12, fontSize: 11.5, fontFamily: 'var(--mono)', color: 'var(--text-2)', display: 'grid', gap: 3 }}>
          {(catalog.data?.modules ?? []).map((m) => (
            <div key={m.module}>
              <span style={{ color: 'var(--accent)' }}>{m.verb}</span> — {m.help}{' '}
              {m.isPersistence ? '⛔' : m.gated ? '⚠ gated' : ''}
            </div>
          ))}
        </div>
      )}

      {/* Terminal */}
      <div className="rc-term">
        {commands.length === 0 && <div className="out">No commands yet. Try `help` or `enum-smb`.</div>}
        {commands.map((c) => (
          <div key={c.id} style={{ marginBottom: 8 }}>
            <div>
              <span className="cmd">operator@{session.target}$ </span>
              {c.command}
            </div>
            {c.decision === 'blocked' && <div className="blocked">✗ blocked — {c.reason}</div>}
            {c.status === 'pending_approval' && (
              <div className="gated">
                ⚠ awaiting approval — {c.reason}
                {canApprove && (
                  <span style={{ marginLeft: 10 }}>
                    <button
                      onClick={() => gate.mutate({ id: c.id, decision: 'approve' })}
                      style={{ background: 'none', border: '1px solid #34d399', color: '#34d399', borderRadius: 5, padding: '1px 8px', cursor: 'pointer', fontFamily: 'var(--mono)', fontSize: 11 }}
                    >
                      approve
                    </button>{' '}
                    <button
                      onClick={() => gate.mutate({ id: c.id, decision: 'deny' })}
                      style={{ background: 'none', border: '1px solid #f0666b', color: '#f0666b', borderRadius: 5, padding: '1px 8px', cursor: 'pointer', fontFamily: 'var(--mono)', fontSize: 11 }}
                    >
                      deny
                    </button>
                  </span>
                )}
              </div>
            )}
            {c.output && <div className="out">{c.output}</div>}
          </div>
        ))}
      </div>

      {session.status === 'active' && canOperate && (
        <form
          className="rc-terminput"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) submit.mutate(input.trim());
          }}
        >
          <span className="pr">$</span>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="enum-smb"
            aria-label="operator command"
            disabled={submit.isPending}
          />
        </form>
      )}
    </div>
  );
}
