import { useMemo } from 'react';
import { useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Board, SeverityChip, type BoardColumn, type SeverityLevel } from '@redcell/design-system';
import { normalizeFindingTitle } from '@redcell/orchestration';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getEngagement, getAuthorization } from '../lib/queries.ts';
import {
  listFindings,
  updateFindingStatus,
  FINDING_COLUMNS,
  type FindingRow,
  type FindingStatus,
} from '../lib/findings.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';

const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function FindingsBoardPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canTriage = ['owner', 'admin', 'lead', 'analyst', 'operator'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const findings = useQuery({
    queryKey: ['findings', activeOrgId, engagementId],
    queryFn: () => listFindings(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    select: (r) => r.findings,
  });

  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: FindingStatus }) =>
      updateFindingStatus(activeOrgId!, id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['findings', activeOrgId, engagementId] });
      qc.invalidateQueries({ queryKey: ['findings', activeOrgId] });
    },
  });

  const columns: BoardColumn<FindingRow>[] = useMemo(() => {
    const all = findings.data ?? [];
    return FINDING_COLUMNS.map((c) => ({
      key: c.key,
      title: c.label,
      accent: c.accent,
      items: all
        .filter((f) => f.status === c.key)
        .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)),
    }));
  }, [findings.data]);

  const total = findings.data?.length ?? 0;

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data?.name ?? 'Engagement'}
        auth={auth.data ?? null}
        activeTab="findings"
        engagementId={engagementId}
      />
      <div className="page-h" style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div>
          <h1>Findings</h1>
          <p>Triage board · {total} finding{total === 1 ? '' : 's'} this engagement.</p>
        </div>
      </div>

      {findings.isLoading ? (
        <div className="empty">Loading findings…</div>
      ) : total === 0 ? (
        <EmptyState title="No findings yet">
          Findings appear here as agent runs confirm them. Dispatch a run from the Runs tab against
          in-scope, authorized targets.
        </EmptyState>
      ) : (
        <Board
          columns={columns}
          getKey={(f) => f.id}
          renderCard={(f) => (
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <SeverityChip level={f.severity as SeverityLevel} />
                {f.cve && <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)' }}>{f.cve}</span>}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--head)', lineHeight: 1.3 }}>{normalizeFindingTitle(f.title)}</div>
              {f.target && (
                <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--muted)', wordBreak: 'break-all' }}>{f.target}</div>
              )}
              {canTriage && (
                <select
                  className="orgswitch"
                  style={{ fontSize: 11, padding: '3px 6px', marginTop: 2 }}
                  value={f.status}
                  disabled={move.isPending}
                  onChange={(e) => move.mutate({ id: f.id, status: e.target.value as FindingStatus })}
                  aria-label={`change status of ${f.title}`}
                >
                  {FINDING_COLUMNS.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        />
      )}
    </div>
  );
}
