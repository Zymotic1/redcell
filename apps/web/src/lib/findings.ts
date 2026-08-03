import { gateway } from './gateway.ts';
import type { Severity } from './queries.ts';

export type FindingStatus =
  | 'open'
  | 'triaged'
  | 'confirmed'
  | 'remediating'
  | 'fixed'
  | 'accepted_risk'
  | 'false_positive';

export interface FindingRow {
  id: string;
  engagement_id: string;
  run_id: string | null;
  title: string;
  severity: Severity;
  status: FindingStatus;
  target: string | null;
  cve: string | null;
  created_at: string;
  engagement: string | null;
  client: string | null;
}

/** Org-wide findings (Findings Library) or one engagement's findings (triage board). */
export function listFindings(orgId: string, engagementId?: string) {
  const qs = new URLSearchParams({ orgId });
  if (engagementId) qs.set('engagementId', engagementId);
  return gateway.get<{ findings: FindingRow[] }>(`/api/findings?${qs.toString()}`);
}

/** Move a finding through triage (service-role-signed via the gateway; audited). */
export function updateFindingStatus(orgId: string, id: string, status: FindingStatus) {
  return gateway.patch<{ ok: boolean }>(`/api/findings/${id}`, { orgId, status });
}

/** Board column order + display labels, aligned to the finding_status enum. */
export const FINDING_COLUMNS: { key: FindingStatus; label: string; accent: string }[] = [
  { key: 'open', label: 'Open', accent: 'var(--muted)' },
  { key: 'triaged', label: 'Triaged', accent: 'var(--sev-info)' },
  { key: 'confirmed', label: 'Confirmed', accent: 'var(--sev-high)' },
  { key: 'remediating', label: 'Remediating', accent: 'var(--accent)' },
  { key: 'fixed', label: 'Fixed', accent: 'var(--sev-low)' },
  { key: 'accepted_risk', label: 'Accepted', accent: 'var(--muted)' },
  { key: 'false_positive', label: 'False positive', accent: 'var(--muted)' },
];

export const FINDING_STATUS_LABEL: Record<FindingStatus, string> = Object.fromEntries(
  FINDING_COLUMNS.map((c) => [c.key, c.label]),
) as Record<FindingStatus, string>;
