import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { DataTable, StatusPill, type Column } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getEngagement, getAuthorization } from '../lib/queries.ts';
import { listMembers, type OrgMember } from '../lib/team.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  lead: 'Engagement Lead',
  operator: 'Operator',
  analyst: 'Reviewer',
  client_stakeholder: 'Client stakeholder',
};

export function TeamPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId } = useAuth();
  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const members = useQuery({
    queryKey: ['members', activeOrgId],
    queryFn: () => listMembers(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.members,
  });

  const firm = (members.data ?? []).filter((m) => m.role !== 'client_stakeholder');
  const stakeholders = (members.data ?? []).filter((m) => m.role === 'client_stakeholder');

  const cols: Column<OrgMember>[] = [
    {
      key: 'email',
      header: 'Member',
      render: (m) => <span style={{ fontWeight: 600, color: 'var(--head)' }}>{m.email ?? short(m.user_id)}</span>,
    },
    { key: 'role', header: 'Role', width: '180px', render: (m) => <StatusPill tone="muted">{ROLE_LABEL[m.role] ?? m.role}</StatusPill> },
    { key: 'created_at', header: 'Member since', width: '150px', mono: true, render: (m) => new Date(m.created_at).toLocaleDateString() },
  ];

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data?.name ?? 'Engagement'}
        auth={auth.data ?? null}
        activeTab="team"
        engagementId={engagementId}
      />
      <div className="page-h">
        <h1>Team</h1>
        <p>Firm members with access to this engagement, and client stakeholders.</p>
      </div>

      <section style={{ marginBottom: 22 }}>
        <h3 style={{ fontSize: 14, color: 'var(--head)', margin: '0 0 10px' }}>Firm members</h3>
        {members.isLoading ? (
          <div className="empty">Loading members…</div>
        ) : (
          <DataTable
            columns={cols}
            rows={firm}
            getKey={(m) => m.user_id}
            empty={<EmptyState title="No members">No firm members found for this org.</EmptyState>}
          />
        )}
      </section>

      <section>
        <h3 style={{ fontSize: 14, color: 'var(--head)', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
          Client stakeholders
          <StatusPill tone="muted">read-only portal</StatusPill>
        </h3>
        {stakeholders.length === 0 ? (
          <EmptyState title="No client stakeholders yet">
            Invite a client contact as a <code>client_stakeholder</code> to give them a read-only view
            of this engagement's findings and remediation.
          </EmptyState>
        ) : (
          <DataTable columns={cols} rows={stakeholders} getKey={(m) => m.user_id} />
        )}
      </section>
    </div>
  );
}

const short = (s: string) => (s.length > 12 ? s.slice(0, 10) + '…' : s);
