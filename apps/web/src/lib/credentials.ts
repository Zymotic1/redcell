import { gateway } from './gateway.ts';

export interface Credential {
  id: string;
  engagement_id: string | null;
  name: string;
  method: string;
  applies_to: string | null;
  scope: 'engagement' | 'shared';
  username: string | null;
  secret: string; // always masked ("••••••••")
  last_used_at: string | null;
  created_at: string;
}

export const CRED_METHODS = ['form', 'cookie', 'header', 'bearer', 'basic', 'ntlm', 'ssh_key', 'api_key'];

export function listCredentials(orgId: string, engagementId: string) {
  return gateway.get<{ credentials: Credential[] }>(
    `/api/engagements/${engagementId}/credentials?orgId=${orgId}`,
  );
}

export function addCredential(
  orgId: string,
  engagementId: string,
  c: { name: string; method: string; applies_to?: string; scope?: 'engagement' | 'shared'; username?: string; secret?: string },
) {
  return gateway.post<{ ok: boolean }>(`/api/engagements/${engagementId}/credentials`, { orgId, ...c });
}

export function deleteCredential(orgId: string, id: string) {
  return gateway.del<{ ok: boolean }>(`/api/credentials/${id}?orgId=${orgId}`);
}
