import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { StatTile, KpiRow, Button, StatusPill, SeverityChip } from '@redcell/design-system';
import type { PillTone, SeverityLevel } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { counts, portfolioSummary, type AttentionItem, type PortfolioFinding } from '../lib/queries.ts';
import { EmptyState } from '../components/EmptyState.tsx';

export function PortfolioDashboard() {
  const { activeOrgId } = useAuth();

  const c = useQuery({
    queryKey: ['counts', activeOrgId],
    queryFn: () => counts(activeOrgId!),
    enabled: !!activeOrgId,
  });
  const s = useQuery({
    queryKey: ['portfolio', activeOrgId],
    queryFn: () => portfolioSummary(activeOrgId!),
    enabled: !!activeOrgId,
  });

  const isLoading = c.isLoading || s.isLoading;
  const k = s.data?.kpis;

  return (
    <div className="page">
      <div className="page-h">
        <h1>Portfolio</h1>
        <p>Firm-wide operational picture — every engagement, run, and finding across your firm.</p>
      </div>

      {/* KPI row — real firm metrics with context sub-lines (prototype §Portfolio). */}
      <KpiRow cols={4}>
        <StatTile
          label="Active engagements"
          value={isLoading ? '—' : (k?.activeEngagements ?? 0)}
          sub={`${c.data?.engagements ?? 0} total · ${c.data?.clients ?? 0} clients`}
        />
        <StatTile
          label="Runs in progress"
          value={isLoading ? '—' : (k?.runsInProgress ?? 0)}
          sub={
            (k?.runsInProgress ?? 0) > 0
              ? `across ${k?.runsEngagements} engagement${(k?.runsEngagements ?? 0) > 1 ? 's' : ''}`
              : `${c.data?.runs ?? 0} run${(c.data?.runs ?? 0) === 1 ? '' : 's'} total`
          }
        />
        <StatTile
          label="Open criticals"
          value={isLoading ? '—' : (k?.openCriticals ?? 0)}
          sub={(k?.openCriticals ?? 0) > 0 ? 'awaiting triage / report' : 'none open'}
        />
        <StatTile
          label="Findings"
          value={isLoading ? '—' : (c.data?.findings ?? 0)}
          sub="across all engagements"
        />
      </KpiRow>

      {/* Empty firm → guided first-run CTA. */}
      {!isLoading && (c.data?.engagements ?? 0) === 0 ? (
        <div style={{ marginTop: 22 }}>
          <EmptyState
            title="No engagements yet"
            action={
              <Link to="/engagements">
                <Button variant="primary">Create your first engagement</Button>
              </Link>
            }
          >
            An engagement is a scoped, authorized pentest project. Create one to define its client,
            scope, and authorization — then dispatch governed agent runs against in-scope targets.
          </EmptyState>
        </div>
      ) : (
        <div className="dash-two">
          <AttentionCard items={s.data?.attention ?? []} loading={isLoading} />
          <FindingsCard findings={s.data?.latestFindings ?? []} loading={isLoading} />
        </div>
      )}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rc-stat" style={{ display: 'grid', gap: 2, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
        <h3 style={{ margin: 0, color: 'var(--head)', fontSize: 14 }}>{title}</h3>
        <div className="sp" style={{ flex: 1 }} />
        {action}
      </div>
      {children}
    </section>
  );
}

function AttentionCard({ items, loading }: { items: AttentionItem[]; loading: boolean }) {
  const tone: Record<AttentionItem['tone'], PillTone> = {
    danger: 'danger',
    warning: 'warning',
    muted: 'muted',
  };
  return (
    <Card
      title="Engagements needing attention"
      action={
        <Link to="/engagements" className="dash-link">
          View all
        </Link>
      }
    >
      {loading ? (
        <Row muted>Loading…</Row>
      ) : items.length === 0 ? (
        <Row muted>Nothing needs attention — every engagement is on track.</Row>
      ) : (
        items.map((it) => (
          <Link
            key={`${it.engagementId}-${it.label}`}
            to="/engagements/$engagementId"
            params={{ engagementId: it.engagementId }}
            className="dash-row"
          >
            <StatusPill tone={tone[it.tone]}>{it.label}</StatusPill>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="dash-row__t">
                {it.engagement} <span style={{ color: 'var(--muted)' }}>· {it.client}</span>
              </div>
              <div className="dash-row__m">{it.note}</div>
            </div>
          </Link>
        ))
      )}
    </Card>
  );
}

function FindingsCard({ findings, loading }: { findings: PortfolioFinding[]; loading: boolean }) {
  return (
    <Card
      title="Latest findings"
      action={
        <Link to="/findings" className="dash-link">
          Library
        </Link>
      }
    >
      {loading ? (
        <Row muted>Loading…</Row>
      ) : findings.length === 0 ? (
        <Row muted>No findings yet — dispatch a run to start generating them.</Row>
      ) : (
        findings.map((f) => (
          <div key={f.id} className="dash-row">
            <SeverityChip level={f.severity as SeverityLevel} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="dash-row__t">{f.title}</div>
              <div className="dash-row__m">
                {f.engagement} · {f.client}
              </div>
            </div>
          </div>
        ))
      )}
    </Card>
  );
}

function Row({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <div
      style={{
        padding: '10px 0',
        fontSize: 13,
        color: muted ? 'var(--muted)' : 'var(--text-2)',
      }}
    >
      {children}
    </div>
  );
}
