import { gateway } from './gateway.ts';

export interface ReportSummary {
  id: string;
  engagement_id: string;
  audience: string;
  status: string;
  title: string;
  created_at: string;
}

export type ReportAudience = 'executive' | 'technical' | 'compliance' | 'client';

export const REPORT_AUDIENCES: { key: ReportAudience; label: string; blurb: string }[] = [
  { key: 'executive', label: 'Senior Management', blurb: 'Board / C-suite · business risk, no jargon' },
  { key: 'client', label: 'Customer Report', blurb: 'Full technical findings + evidence' },
  { key: 'compliance', label: 'Regulatory', blurb: 'Standard crosswalk + attestation' },
  { key: 'technical', label: 'Technical', blurb: 'Engineering audience · methodology + findings' },
];

export interface ReportContent {
  title: string;
  generated_at: string;
  engagement: string;
  audience: ReportAudience | 'custom';
  standard?: string;
  template_key?: string;
  nist_bound: boolean;
  summary: string;
  severity_counts: Record<string, number>;
  sections: Array<{ key: string; title: string; body: string; required: boolean }>;
  findings: Array<{
    title: string;
    severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
    target: string | null;
    cve: string | null;
    status: string;
    evidence: Record<string, unknown>;
    /** Pre-rendered NIST SP 800-115 evidence block (markdown). */
    block: string;
    validation: { supported: boolean; gaps: string[]; claimsExploitation: boolean };
  }>;
  evidence_gaps: Array<{ finding: string; gaps: string[] }>;
}

/** A user-defined custom report template (report builder). Stored in org settings. */
export interface ReportTemplateSection {
  key: string;
  title: string;
  required: boolean;
}
export interface ReportTemplate {
  id: string;
  name: string;
  authority?: string;
  sections: ReportTemplateSection[];
}

export function listReports(orgId: string, engagementId: string) {
  return gateway.get<{ reports: ReportSummary[] }>(
    `/api/reports?orgId=${orgId}&engagementId=${engagementId}`,
  );
}

export function generateReport(
  orgId: string,
  engagementId: string,
  audience: ReportAudience = 'technical',
  templateId?: string,
) {
  return gateway.post<{ reportId: string }>('/api/reports', { orgId, engagementId, audience, templateId });
}

export function getReport(orgId: string, reportId: string) {
  return gateway.get<{ report: { id: string; title: string; content: ReportContent } }>(
    `/api/reports/${reportId}?orgId=${orgId}`,
  );
}
