import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill, RUN_STATUS_TONE, type PillTone } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getAuthorization, getEngagement } from '../lib/queries.ts';
import { deleteRun, dispatchRun, listRuns } from '../lib/runs.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { TrashIcon } from '../components/TrashIcon.tsx';

/**
 * Objective presets. Default is a FULL penetration test so a scoped target (even a single
 * IP) drives detection → exploitation without the operator having to hand-write it. None of
 * these name specific hosts/ports — they key off "the in-scope targets" so they scale.
 */
const OBJECTIVE_PRESETS: { label: string; value: string }[] = [
  {
    label: 'Full penetration test',
    value:
      'Perform a full penetration test of the in-scope targets: comprehensively enumerate the attack surface, identify vulnerabilities, and — with approval where required — exploit them to confirm impact and capture evidence. Where a shell or session is obtained, report it.',
  },
  {
    label: 'Web app exploitation',
    value:
      'Full web-application penetration test of the in-scope web services: enumerate the app, find OWASP Top 10 vulnerabilities (SQL injection, XSS, broken auth/access control, etc.), and exploit them (with approval) to confirm impact and capture proof.',
  },
  {
    label: 'Recon only (no exploitation)',
    value:
      'Reconnaissance and service enumeration of the in-scope targets — detection only. Identify and document services, versions, and potential weaknesses; do not exploit.',
  },
];

export function RunsPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const role = memberships.find((m) => m.org_id === activeOrgId)?.role ?? '';
  const canRun = ['owner', 'admin', 'lead'].includes(role);
  const [objective, setObjective] = useState(OBJECTIVE_PRESETS[0]!.value);

  const eng = useQuery({
    queryKey: ['engagement', engagementId],
    queryFn: () => getEngagement(engagementId),
  });
  const auth = useQuery({
    queryKey: ['authorization', engagementId],
    queryFn: () => getAuthorization(engagementId),
  });
  const runs = useQuery({
    queryKey: ['runs', activeOrgId, engagementId],
    queryFn: () => listRuns(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    refetchInterval: 4000,
  });

  const dispatch = useMutation({
    mutationFn: () => dispatchRun(activeOrgId!, engagementId, objective.trim()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['runs', activeOrgId, engagementId] }),
  });

  const del = useMutation({
    mutationFn: (runId: string) => deleteRun(activeOrgId!, runId),
    onSuccess: () => {
      // Prefix-invalidate ALL runs views (any engagement) + the portfolio active-runs widget, so a
      // deleted run never lingers on a cross-engagement view that this engagement-scoped key misses.
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['portfolio'] });
      qc.invalidateQueries({ queryKey: ['counts', activeOrgId] });
    },
  });

  if (eng.isLoading) return <div className="empty">Loading…</div>;
  if (!eng.data) return <div className="empty">Engagement not found.</div>;

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data.name}
        auth={auth.data ?? null}
        activeTab="runs"
        engagementId={engagementId}
      />

      {canRun && (
        <form
          className="rc-stat"
          style={{ marginBottom: 18, display: 'grid', gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (objective.trim()) dispatch.mutate();
          }}
        >
          <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
            Run objective (captured once — feeds the agent's planner)
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {OBJECTIVE_PRESETS.map((p) => {
              const active = objective === p.value;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setObjective(p.value)}
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: '4px 10px',
                    borderRadius: 999,
                    cursor: 'pointer',
                    border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    background: active ? 'var(--accent-wash)' : 'var(--surface)',
                    color: active ? 'var(--accent)' : 'var(--text-2)',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <textarea
            className="orgswitch"
            rows={2}
            style={{ resize: 'vertical', fontFamily: 'inherit' }}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button variant="primary" size="sm" type="submit" disabled={dispatch.isPending}>
              {dispatch.isPending ? 'Dispatching…' : 'Dispatch governed run'}
            </Button>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              Blocked unless the engagement has a valid signed authorization + in-scope target.
            </span>
          </div>
          {dispatch.isError && (
            <div className="auth-err">{(dispatch.error as Error).message}</div>
          )}
        </form>
      )}

      {runs.isLoading ? (
        <div className="empty">Loading runs…</div>
      ) : (runs.data?.runs.length ?? 0) === 0 ? (
        <EmptyState title="No runs yet">
          Dispatch a governed run to send an agent against the authorized, in-scope targets. Findings
          are produced by real tools, streamed here, and persisted to the engagement.
        </EmptyState>
      ) : (
        <div className="rc-stat" style={{ padding: 0 }}>
          {del.isError && (
            <div className="auth-err" style={{ margin: '12px 16px 0' }}>
              {(del.error as Error).message}
            </div>
          )}
          {runs.data!.runs.map((r) => (
            <div
              key={r.id}
              style={{
                display: 'flex',
                gap: 12,
                alignItems: 'center',
                padding: '13px 16px',
                borderTop: '1px solid var(--border-soft)',
              }}
            >
              <Link
                to="/engagements/$engagementId/runs/$runId"
                params={{ engagementId, runId: r.id }}
                style={{
                  display: 'flex',
                  gap: 12,
                  alignItems: 'center',
                  flex: 1,
                  minWidth: 0,
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{r.objective}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
                    {r.id.slice(0, 8)} · {new Date(r.created_at).toLocaleString()}
                  </div>
                </div>
                <StatusPill tone={(RUN_STATUS_TONE[r.status] ?? 'muted') as PillTone}>
                  {r.status}
                </StatusPill>
              </Link>
              {canRun && (
                <button
                  type="button"
                  className="rc-trashbtn"
                  aria-label={`Delete run ${r.id.slice(0, 8)}`}
                  title="Delete run (removes its findings and activity)"
                  disabled={del.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Delete this run?\n\nThis permanently removes the run, its findings, and its activity trail. This cannot be undone.',
                      )
                    )
                      del.mutate(r.id);
                  }}
                >
                  <TrashIcon />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
