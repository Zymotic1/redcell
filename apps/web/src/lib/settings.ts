import { gateway } from './gateway.ts';
import type { EngineId, Domain } from '@redcell/orchestration';
import type { ReportTemplate } from './reports.ts';

export type AutonomyLevel = 'supervised' | 'semi' | 'autonomous';

/** Firm-wide config bag (jsonb). Panels read/patch their own slice. */
export interface OrgSettings {
  enabledEngines?: EngineId[];
  enginePreference?: Partial<Record<Domain, EngineId>>;
  autonomy?: AutonomyLevel;
  /** checkpoint key → policy ('autonomous' | 'advisory' | 'mandatory'); mandatory floors are fixed. */
  hitl?: Record<string, 'autonomous' | 'advisory' | 'mandatory'>;
  branding?: { productName?: string; accent?: string };
  /** Custom report templates from the report builder. */
  reportTemplates?: ReportTemplate[];
}

export function getOrgSettings(orgId: string) {
  return gateway.get<{ settings: OrgSettings }>(`/api/orgs/${orgId}/settings`);
}

/** Patch a slice of the settings bag (server merges); `section` labels the audit event. */
export function updateOrgSettings(orgId: string, settings: Partial<OrgSettings>, section?: string) {
  return gateway.put<{ ok: boolean; settings: OrgSettings }>(`/api/orgs/${orgId}/settings`, {
    settings,
    section,
  });
}
