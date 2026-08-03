import { useQuery } from '@tanstack/react-query';
import { DataTable, StatusPill, type Column } from '@redcell/design-system';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { listMembers, type OrgMember } from '../../lib/team.ts';
import { EmptyState } from '../../components/EmptyState.tsx';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  lead: 'Engagement Lead',
  operator: 'Operator',
  analyst: 'Reviewer',
  client_stakeholder: 'Client stakeholder',
};

/** Members & Roles (Phase B4) — firm roster with roles. Read-only today; SSO/SCIM (WorkOS)
 * and role management land in the enterprise phase (see PROTOTYPE-PARITY §D). */
export function MembersPanel() {
  const { activeOrgId } = useAuth();
  const members = useQuery({
    queryKey: ['members', activeOrgId],
    queryFn: () => listMembers(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.members,
  });

  const cols: Column<OrgMember>[] = [
    {
      key: 'email',
      header: 'Member',
      render: (m) => <span style={{ fontWeight: 600, color: 'var(--head)' }}>{m.email ?? m.user_id.slice(0, 10)}</span>,
    },
    { key: 'role', header: 'Role', width: '180px', render: (m) => <StatusPill tone="muted">{ROLE_LABEL[m.role] ?? m.role}</StatusPill> },
    { key: 'created_at', header: 'Member since', width: '150px', mono: true, render: (m) => new Date(m.created_at).toLocaleDateString() },
  ];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Members & Roles</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          Firm members and their roles. Enterprise SSO (SAML) + SCIM provisioning arrive in a later phase.
        </p>
      </div>
      {members.isLoading ? (
        <div className="empty">Loading members…</div>
      ) : (
        <DataTable
          columns={cols}
          rows={members.data ?? []}
          getKey={(m) => m.user_id}
          empty={<EmptyState title="No members">No firm members found.</EmptyState>}
        />
      )}
    </div>
  );
}
