import { gateway } from './gateway.ts';

export interface OrgMember {
  user_id: string;
  email: string | null;
  role: string;
  created_at: string;
}

/** Firm members of an org (Team tab), with email + role (email resolved server-side). */
export function listMembers(orgId: string) {
  return gateway.get<{ members: OrgMember[] }>(`/api/orgs/${orgId}/members`);
}
