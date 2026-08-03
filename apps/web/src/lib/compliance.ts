import { gateway } from './gateway.ts';
import type { ComplianceProfile, CompiledInstruction } from '@redcell/compliance';

export interface OrgProfile {
  id: string;
  key: string;
  name: string;
  version: number;
  class: 'standard' | 'custom';
  is_approved: boolean;
}

export function getLibrary() {
  return gateway.get<{ profiles: ComplianceProfile[] }>('/api/compliance/library');
}

export function listOrgProfiles(orgId: string) {
  return gateway.get<{ profiles: OrgProfile[] }>(`/api/compliance/profiles?orgId=${orgId}`);
}

export function instantiateStarter(orgId: string, key: string) {
  return gateway.post<{ id: string; approved: boolean }>('/api/compliance/profiles', { orgId, key });
}

export function approveProfile(orgId: string, id: string) {
  return gateway.post<{ ok: boolean }>(`/api/compliance/profiles/${id}/approve`, { orgId });
}

export function assignProfile(orgId: string, engagementId: string, profileId: string | null) {
  return gateway.put<{ ok: boolean }>(`/api/engagements/${engagementId}/profile`, {
    orgId,
    profileId,
  });
}

export function getCompiled(orgId: string, engagementId: string) {
  return gateway.get<{
    profile: { key: string; name: string; class: string } | null;
    compiled?: CompiledInstruction;
  }>(`/api/compliance/compile?orgId=${orgId}&engagementId=${engagementId}`);
}
