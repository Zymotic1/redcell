import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { DataTable, SeverityChip, StatusPill, type Column, type SeverityLevel } from '@redcell/design-system';
import { normalizeFindingTitle } from '@redcell/orchestration';
import { useAuth } from '../auth/AuthProvider.tsx';
import { listFindings, FINDING_STATUS_LABEL, type FindingRow } from '../lib/findings.ts';
import { EmptyState } from '../components/EmptyState.tsx';

const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const SEV_FILTERS: (SeverityLevel | 'all')[] = ['all', 'critical', 'high', 'medium', 'low', 'info'];

export function FindingsLibraryPage() {
  const { activeOrgId } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [sev, setSev] = useState<SeverityLevel | 'all'>('all');

  const findings = useQuery({
    queryKey: ['findings', activeOrgId],
    queryFn: () => listFindings(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.findings,
  });

  const rows = useMemo(() => {
    const all = findings.data ?? [];
    const needle = q.trim().toLowerCase();
    return all
      .filter((f) => (sev === 'all' ? true : f.severity === sev))
      .filter((f) =>
        needle
          ? [f.title, f.engagement, f.client, f.cve, f.target]
              .filter(Boolean)
              .some((s) => (s as string).toLowerCase().includes(needle))
          : true,
      )
      .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
  }, [findings.data, q, sev]);

  // Trend insight: a vuln class (by CVE or title keyword) that recurs across engagements.
  const insight = useMemo(() => trend(findings.data ?? []), [findings.data]);

  const columns: Column<FindingRow>[] = [
    { key: 'title', header: 'Finding', render: (f) => <span style={{ fontWeight: 600, color: 'var(--head)' }}>{normalizeFindingTitle(f.title)}</span> },
    { key: 'severity', header: 'Sev', width: '90px', render: (f) => <SeverityChip level={f.severity as SeverityLevel} /> },
    { key: 'cve', header: 'CVE', width: '130px', mono: true, render: (f) => f.cve ?? '—' },
    { key: 'engagement', header: 'Engagement', render: (f) => f.engagement ?? '—' },
    { key: 'client', header: 'Client', render: (f) => f.client ?? '—' },
    { key: 'status', header: 'Status', width: '120px', render: (f) => <StatusPill tone="muted">{FINDING_STATUS_LABEL[f.status]}</StatusPill> },
    { key: 'created_at', header: 'First seen', width: '110px', mono: true, render: (f) => new Date(f.created_at).toLocaleDateString() },
  ];

  return (
    <div className="page">
      <div className="page-h">
        <h1>Findings Library</h1>
        <p>Every finding across all engagements — a searchable knowledge base.</p>
      </div>

      {insight && (
        <div className="rc-insight" style={{ marginBottom: 14 }}>
          <strong>Trend:</strong> {insight}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <input
          className="orgswitch"
          style={{ flex: 1, minWidth: 220, fontFamily: 'var(--mono)' }}
          placeholder={`Search ${findings.data?.length ?? 0} findings by title, CVE, engagement, client…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="search findings"
        />
        <div style={{ display: 'flex', gap: 6 }}>
          {SEV_FILTERS.map((s) => (
            <button
              key={s}
              className={s === sev ? 'rc-chip rc-chip--sel' : 'rc-chip'}
              onClick={() => setSev(s)}
              type="button"
            >
              {s === 'all' ? 'All' : s}
            </button>
          ))}
        </div>
      </div>

      {findings.isLoading ? (
        <div className="empty">Loading findings…</div>
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          getKey={(f) => f.id}
          onRowClick={(f) =>
            f.run_id
              ? navigate({
                  to: '/engagements/$engagementId/runs/$runId',
                  params: { engagementId: f.engagement_id, runId: f.run_id },
                })
              : navigate({ to: '/engagements/$engagementId/findings', params: { engagementId: f.engagement_id } })
          }
          empty={
            <EmptyState title={q || sev !== 'all' ? 'No findings match your filters' : 'No findings yet'}>
              Findings are produced by live agent runs against authorized, in-scope targets. Dispatch a
              run from an engagement to start generating them.
            </EmptyState>
          }
        />
      )}
    </div>
  );
}

/** Cheap recurrence heuristic for the trend banner: same CVE or title-keyword in ≥2 engagements. */
function trend(findings: FindingRow[]): string | null {
  const byKey = new Map<string, Set<string>>();
  for (const f of findings) {
    const key = f.cve ?? keyword(f.title);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, new Set());
    if (f.engagement) byKey.get(key)!.add(f.engagement);
  }
  let best: { key: string; n: number } | null = null;
  for (const [key, engs] of byKey) if (engs.size >= 2 && (!best || engs.size > best.n)) best = { key, n: engs.size };
  return best ? `${best.key} has appeared in ${best.n} engagements — consider a client-wide advisory and a reusable remediation template.` : null;
}

function keyword(title: string): string | null {
  const t = title.toLowerCase();
  for (const k of ['sql injection', 'xss', 'idor', 'ssrf', 'rce', 'path traversal', 'authentication bypass'])
    if (t.includes(k)) return k.replace(/\b\w/g, (c) => c.toUpperCase());
  return null;
}
