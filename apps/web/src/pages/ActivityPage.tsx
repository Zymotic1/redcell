import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { StatusPill, type PillTone } from '@redcell/design-system';
import { normalizeActivity } from '@redcell/orchestration';
import { getEngagement, getAuthorization } from '../lib/queries.ts';
import { listEngagementActivity, type AuditEvent } from '../lib/activity.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';

const DECISION_TONE: Record<string, PillTone> = {
  allowed: 'success',
  blocked: 'danger',
  gated: 'warning',
  denied: 'danger',
};

export function ActivityPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const events = useQuery({
    queryKey: ['activity', engagementId],
    queryFn: () => listEngagementActivity(engagementId),
  });

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data?.name ?? 'Engagement'}
        auth={auth.data ?? null}
        activeTab="activity"
        engagementId={engagementId}
      />
      <div className="page-h">
        <h1>Activity</h1>
        <p>Immutable audit trail — every action, decision, and authorization reference.</p>
      </div>

      {events.isLoading ? (
        <div className="empty">Loading audit trail…</div>
      ) : (events.data ?? []).length === 0 ? (
        <EmptyState title="No activity yet">
          Every governed action — dispatch, scope change, HITL decision, finding transition — is
          recorded here as it happens.
        </EmptyState>
      ) : (
        <div className="rc-alog">
          {(events.data ?? []).map((e) => (
            <Row key={e.id} e={e} />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ e }: { e: AuditEvent }) {
  const ref = (e.meta?.run_id || e.meta?.finding_id || e.meta?.session_id) as string | undefined;
  // Hide the tools: capability-phrased label + scrubbed detail (raw stays in the record).
  const n = normalizeActivity({ action: e.action, subject: e.subject, decision: e.decision });
  return (
    <div className="rc-alog__row">
      <time className="rc-alog__time">{new Date(e.created_at).toLocaleString()}</time>
      <div className="rc-alog__body">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="rc-alog__act">{n.label}</span>
          {e.decision && (
            <StatusPill tone={DECISION_TONE[e.decision] ?? 'muted'}>{e.decision}</StatusPill>
          )}
        </div>
        {n.detail && <div className="rc-alog__subj">{n.detail}</div>}
      </div>
      <div className="rc-alog__meta">
        {e.actor ? <span title="actor">{e.actor === 'engine' || e.actor === 'system' ? e.actor : short(e.actor)}</span> : null}
        {ref && <span className="rc-mono" style={{ opacity: 0.7 }}>{short(ref)}</span>}
      </div>
    </div>
  );
}

const short = (s: string) => (s.length > 10 ? s.slice(0, 8) + '…' : s);
