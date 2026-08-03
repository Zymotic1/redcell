import { Link, useParams, useNavigate } from '@tanstack/react-router';
import { useQuery as useRQ } from '@tanstack/react-query';
import {
  Button,
  StatusPill,
  SeverityChip,
  ENGAGEMENT_STATUS_TONE,
  RUN_STATUS_TONE,
  type PillTone,
  type SeverityLevel,
} from '@redcell/design-system';
import { canDispatchRun, type ScopeEntry, type AuthorizationRecord } from '@redcell/policy';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getAuthorization, getEngagement, listScopeTargets } from '../lib/queries.ts';
import { listRuns } from '../lib/runs.ts';
import { listFindings } from '../lib/findings.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';

const SEV_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const;
const CADENCE_LABEL: Record<string, string> = { one_off: 'One-off', scheduled: 'Scheduled', continuous: 'Continuous' };

export function EngagementOverview() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId } = useAuth();
  const navigate = useNavigate();

  const eng = useRQ({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useRQ({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const scope = useRQ({ queryKey: ['scope', engagementId], queryFn: () => listScopeTargets(engagementId) });
  const runs = useRQ({
    queryKey: ['runs', activeOrgId, engagementId],
    queryFn: () => listRuns(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    select: (r) => r.runs,
  });
  const findings = useRQ({
    queryKey: ['findings', activeOrgId, engagementId],
    queryFn: () => listFindings(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    select: (r) => r.findings,
  });

  if (eng.isLoading) return <div className="empty">Loading…</div>;
  if (!eng.data) return <div className="empty">Engagement not found.</div>;

  const scopeEntries: ScopeEntry[] = (scope.data ?? []).map((s) => ({ kind: s.kind, value: s.value, in_scope: s.in_scope }));
  const readiness = canDispatchRun({ authorization: (auth.data as AuthorizationRecord) ?? null, scope: scopeEntries });
  const inScope = (scope.data ?? []).filter((s) => s.in_scope);
  const counts = SEV_ORDER.reduce<Record<string, number>>((a, s) => {
    a[s] = (findings.data ?? []).filter((f) => f.severity === s).length;
    return a;
  }, {});
  const openCount = (findings.data ?? []).filter((f) => f.status === 'open' || f.status === 'triaged').length;
  const total = findings.data?.length ?? 0;

  return (
    <div className="page">
      <EngagementContextBar engagementName={eng.data.name} auth={auth.data ?? null} activeTab="overview" engagementId={engagementId} />

      <div className="page-h" style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ fontSize: 20 }}>{eng.data.name}</h1>
          <p>
            {[eng.data.type, eng.data.lead && `Lead: ${eng.data.lead}`, dateRange(eng.data.starts_on, eng.data.ends_on)]
              .filter(Boolean)
              .join(' · ') || 'Engagement overview'}
          </p>
        </div>
        <span className="sp" style={{ flex: 1 }} />
        <StatusPill tone={(ENGAGEMENT_STATUS_TONE[eng.data.status] ?? 'muted') as PillTone}>{eng.data.status}</StatusPill>
        {readiness.allowed && (
          <Link to="/engagements/$engagementId/runs" params={{ engagementId }} style={{ marginLeft: 10 }}>
            <Button variant="primary" size="sm">New run</Button>
          </Link>
        )}
      </div>

      {/* Readiness gate */}
      <ReadinessCard readiness={readiness} engagementId={engagementId} />

      <div className="dash-two" style={{ marginTop: 14 }}>
        {/* Left column */}
        <div style={{ display: 'grid', gap: 14 }}>
          <Card title="Run activity" action={<Link to="/engagements/$engagementId/runs" params={{ engagementId }} className="dash-link">All runs</Link>}>
            {(runs.data ?? []).length === 0 ? (
              <Muted>No runs yet — dispatch one from the Runs tab.</Muted>
            ) : (
              (runs.data ?? []).slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="dash-row"
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate({ to: '/engagements/$engagementId/runs/$runId', params: { engagementId, runId: r.id } })}
                >
                  <StatusPill tone={(RUN_STATUS_TONE[r.status] ?? 'muted') as PillTone}>{r.status}</StatusPill>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="dash-row__t">{r.objective}</div>
                    <div className="dash-row__m">{new Date(r.created_at).toLocaleString()}</div>
                  </div>
                </div>
              ))
            )}
          </Card>

          <Card title="Attack path — proven route to impact">
            <AttackPath findings={findings.data ?? []} />
          </Card>
        </div>

        {/* Right column */}
        <div style={{ display: 'grid', gap: 14 }}>
          <Card title="Findings" action={<Link to="/engagements/$engagementId/findings" params={{ engagementId }} className="dash-link">Triage</Link>}>
            {total === 0 ? (
              <Muted>No findings yet.</Muted>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  {SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => (
                    <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <SeverityChip level={s as SeverityLevel} />
                      <b style={{ fontSize: 13, color: 'var(--head)' }}>{counts[s] ?? 0}</b>
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {openCount} of {total} awaiting triage / report.
                </div>
              </>
            )}
          </Card>

          <Card title="Scope summary" action={<Link to="/engagements/$engagementId/scope" params={{ engagementId }} className="dash-link">Manage</Link>}>
            {inScope.length === 0 ? (
              <Muted>No in-scope targets defined.</Muted>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {inScope.map((s) => (
                  <span key={s.id} className="rc-mono" style={{ fontSize: 11.5, padding: '3px 8px', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)' }}>
                    {s.value}
                  </span>
                ))}
              </div>
            )}
            {eng.data.profile_id && (
              <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>Compliance profile attached · agents run under its objectives.</div>
            )}
          </Card>

          <Card title="Cadence & scheduling">
            <Kv k="Mode" v={CADENCE_LABEL[eng.data.cadence ?? 'one_off'] ?? eng.data.cadence ?? '—'} />
            <Kv k="Type" v={eng.data.type ?? '—'} />
            <Kv k="Window" v={dateRange(eng.data.starts_on, eng.data.ends_on) || '—'} />
            <Kv k="Last run" v={runs.data?.[0] ? new Date(runs.data[0].created_at).toLocaleDateString() : 'none yet'} />
          </Card>
        </div>
      </div>
    </div>
  );
}

function ReadinessCard({ readiness, engagementId }: { readiness: ReturnType<typeof canDispatchRun>; engagementId: string }) {
  return (
    <div
      className="rc-stat"
      style={{
        borderColor: readiness.allowed ? 'color-mix(in srgb, var(--success) 40%, transparent)' : 'color-mix(in srgb, var(--warning) 40%, transparent)',
        background: readiness.allowed ? 'color-mix(in srgb, var(--success) 7%, transparent)' : 'color-mix(in srgb, var(--warning) 7%, transparent)',
      }}
    >
      <h3 style={{ margin: '0 0 8px', color: 'var(--head)', fontSize: 15 }}>
        {readiness.allowed ? '✓ Ready to dispatch runs' : '⚠ Not ready to dispatch runs'}
      </h3>
      {readiness.allowed ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <p style={{ margin: 0, color: 'var(--text-2)', fontSize: 13, flex: 1, minWidth: 240 }}>
            A valid signed authorization and an in-scope target are in place. Governed agent runs may be dispatched.
          </p>
          <Link to="/engagements/$engagementId/runs" params={{ engagementId }}>
            <Button variant="primary" size="sm">Start an assessment →</Button>
          </Link>
        </div>
      ) : (
        <div style={{ color: 'var(--text-2)', fontSize: 13 }}>
          <p style={{ margin: '0 0 8px' }}>Blocking requirements:</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {readiness.reasons.map((r) => (
              <li key={r} style={{ marginBottom: 4 }}>{humanReason(r)}</li>
            ))}
          </ul>
          <div style={{ marginTop: 14 }}>
            <Link to="/engagements/$engagementId/scope" params={{ engagementId }}>
              <Button variant="primary" size="sm">Set scope & authorization</Button>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Attack path assembled from real findings: recon → highest-impact exploit(s) → impact. */
function AttackPath({ findings }: { findings: { title: string; severity: string; target: string | null }[] }) {
  const impactful = findings
    .filter((f) => f.severity === 'critical' || f.severity === 'high')
    .sort((a, b) => SEV_ORDER.indexOf(a.severity as never) - SEV_ORDER.indexOf(b.severity as never))
    .slice(0, 3);
  if (impactful.length === 0) return <Muted>No exploited path yet — confirmed critical/high findings assemble a route here.</Muted>;
  const nodes = ['Recon', ...impactful.map((f) => f.title), 'Impact'];
  return (
    <div className="rc-attackpath">
      {nodes.map((n, i) => (
        <span key={i} style={{ display: 'inline-flex', alignItems: 'center' }}>
          <span className={i === 0 || i === nodes.length - 1 ? 'rc-apnode rc-apnode--end' : 'rc-apnode rc-apnode--hit'}>{n}</span>
          {i < nodes.length - 1 && <span className="rc-apconn">→</span>}
        </span>
      ))}
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rc-stat" style={{ display: 'grid', gap: 2, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
        <h3 style={{ margin: 0, color: 'var(--head)', fontSize: 14 }}>{title}</h3>
        <span style={{ flex: 1 }} />
        {action}
      </div>
      {children}
    </section>
  );
}
const Muted = ({ children }: { children: React.ReactNode }) => (
  <div style={{ color: 'var(--muted)', fontSize: 12.5, padding: '6px 0' }}>{children}</div>
);
function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '5px 0', borderTop: '1px solid var(--border-soft)' }}>
      <span style={{ color: 'var(--muted)' }}>{k}</span>
      <span style={{ color: 'var(--text-2)', fontWeight: 600 }}>{v}</span>
    </div>
  );
}
function dateRange(a: string | null, b: string | null): string {
  if (!a && !b) return '';
  const f = (d: string | null) => (d ? new Date(d).toLocaleDateString() : '…');
  return `${f(a)} – ${f(b)}`;
}
function humanReason(r: string): string {
  if (r === 'scope:none-defined') return 'No in-scope target defined.';
  if (r.startsWith('authorization:')) {
    const k = r.split(':')[1];
    const map: Record<string, string> = {
      'no-authorization': 'No authorization has been created.',
      unsigned: 'Authorization is not signed.',
      'no-approver': 'Authorization has no approver.',
      expired: 'Authorization has expired.',
      'not-yet-valid': 'Authorization is not yet valid.',
      revoked: 'Authorization has been revoked.',
    };
    return map[k ?? ''] ?? `Authorization invalid (${k}).`;
  }
  return r;
}
