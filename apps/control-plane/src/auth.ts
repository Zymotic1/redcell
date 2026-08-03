/**
 * Auth middleware for the orchestration gateway. Verifies a Supabase (GoTrue) JWT
 * and injects tenant context (org membership + role). The engine is never called
 * directly by the web; every request passes through here so tenant/scope/budget
 * context is attached server-side (control-plane/CLAUDE.md).
 */
import { anonClient, serviceClient } from './supabase.ts';

export interface Membership {
  org_id: string;
  role: string;
}

export interface AuthContext {
  userId: string;
  email: string | null;
  memberships: Membership[];
  hasOrg(orgId: string): boolean;
  roleIn(orgId: string): string | null;
}

const ADMIN_ROLES = new Set(['owner', 'admin', 'lead']);
const OPERATOR_ROLES = new Set(['owner', 'admin', 'lead', 'operator']);

export async function authenticate(bearer: string | undefined): Promise<AuthContext | null> {
  if (!bearer) return null;
  const token = bearer.replace(/^Bearer\s+/i, '');
  if (!token) return null;

  // Verify the JWT with GoTrue (authoritative) rather than decoding locally.
  const { data, error } = await anonClient().auth.getUser(token);
  if (error || !data.user) return null;

  // Load memberships with the service role (bypasses RLS to resolve tenant context).
  const svc = serviceClient();
  const { data: mems } = await svc
    .from('memberships')
    .select('org_id, role')
    .eq('user_id', data.user.id);

  const memberships: Membership[] = (mems ?? []) as Membership[];
  return {
    userId: data.user.id,
    email: data.user.email ?? null,
    memberships,
    hasOrg: (orgId) => memberships.some((m) => m.org_id === orgId),
    roleIn: (orgId) => memberships.find((m) => m.org_id === orgId)?.role ?? null,
  };
}

export function isAdminRole(role: string | null): boolean {
  return role != null && ADMIN_ROLES.has(role);
}

/** Operators (incl. leads/admins/owners) may open sessions and run governed commands. */
export function canOperate(role: string | null): boolean {
  return role != null && OPERATOR_ROLES.has(role);
}
