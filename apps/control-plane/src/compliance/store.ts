/**
 * Persistence bridge for compliance profiles. A profile's full data (objectives,
 * constraints, report_template, class, authority) lives in compliance_profiles.data
 * (jsonb); key/name/version/is_approved are columns (query + approval source of truth).
 */
import type { ComplianceProfile } from '@redcell/compliance';
import { serviceClient } from '../supabase.ts';

const svc = serviceClient();

export function profileFromRow(row: Record<string, unknown>): ComplianceProfile {
  const data = (row.data ?? {}) as Partial<ComplianceProfile>;
  return {
    key: (row.key as string) ?? data.key ?? '',
    name: (row.name as string) ?? data.name ?? '',
    version: (row.version as number) ?? data.version ?? 1,
    class: (data.class as ComplianceProfile['class']) ?? 'standard',
    authority: data.authority ?? '',
    objectives: data.objectives ?? [],
    constraints:
      data.constraints ?? {
        allowed_tool_classes: [],
        required_hitl_actions: [],
        data_retention_days: 365,
        execution_region: 'default',
        redaction_rules: [],
      },
    report_template:
      data.report_template ?? {
        key: 'generic',
        sections: [],
        evidence_retention_days: 365,
        frequency: 'per engagement',
      },
    // Column is authoritative for approval (the approve endpoint updates it).
    is_approved: (row.is_approved as boolean) ?? data.is_approved ?? false,
  };
}

/** Load the compliance profile selected on an engagement, or null if none. */
export async function loadEngagementProfile(
  engagementId: string,
): Promise<ComplianceProfile | null> {
  const { data: eng } = await svc
    .from('engagements')
    .select('profile_id')
    .eq('id', engagementId)
    .maybeSingle();
  const profileId = (eng as { profile_id?: string } | null)?.profile_id;
  if (!profileId) return null;
  const { data: row } = await svc
    .from('compliance_profiles')
    .select('key, name, version, data, is_approved')
    .eq('id', profileId)
    .maybeSingle();
  return row ? profileFromRow(row as Record<string, unknown>) : null;
}
