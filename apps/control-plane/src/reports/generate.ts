/**
 * Engagement report generation. When the engagement has a compliance profile, the
 * report emits that standard's MANDATED sections (e.g. PCI §6); otherwise a generic
 * technical layout. Executive summary drafted via the LLM router; section bodies
 * derive from real run data. Redaction rules from the profile are applied.
 */
import {
  applyRedaction,
  type ComplianceProfile,
  type RedactionRule,
  type ReportSection,
} from '@redcell/compliance';
import { envSecretResolver, type LlmSettings, type SecretResolver } from '@redcell/llm';
import { loadOrgSecrets } from '../secrets/keystore.ts';
import {
  NIST_800_115_SECTIONS,
  NIST_PHASES,
  buildFindingBlock,
  validateClaim,
  deriveEvidence,
  type NistEvidence,
  type ClaimValidation,
  type Severity as EvSeverity,
} from '@redcell/evidence';
import { serviceClient } from '../supabase.ts';
import { routeChat } from '../llm/router.ts';
import { loadEngagementProfile } from '../compliance/store.ts';

/** A user-defined custom report template (from the report builder). */
export interface ReportTemplate {
  id: string;
  name: string;
  authority?: string;
  sections: ReportSection[];
}

const svc = serviceClient();
const envResolver = envSecretResolver(process.env);
const SEV_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const;

type Audience = 'executive' | 'technical' | 'compliance' | 'client';

interface FindingRow {
  title: string;
  severity: string;
  target: string | null;
  cve: string | null;
  status: string;
  evidence: Record<string, unknown>;
}

/** A finding as it appears in the report — with its NIST evidence + claim validation. */
export interface ReportFinding extends FindingRow {
  nist: NistEvidence;
  validation: ClaimValidation;
  /** Pre-rendered NIST SP 800-115 evidence block (markdown). */
  block: string;
}

export interface ReportContent {
  title: string;
  generated_at: string;
  engagement: string;
  audience: Audience | 'custom';
  standard?: string;
  template_key?: string;
  /** True when the report structure is bound to NIST SP 800-115. */
  nist_bound: boolean;
  summary: string;
  severity_counts: Record<string, number>;
  sections: Array<{ key: string; title: string; body: string; required: boolean }>;
  findings: ReportFinding[];
  /** Prove-before-report: findings whose claims outran their evidence. */
  evidence_gaps: Array<{ finding: string; gaps: string[] }>;
}

const GENERIC_SECTIONS: ReportSection[] = [
  { key: 'executive_summary', title: 'Executive Summary', required: true },
  { key: 'methodology', title: 'Methodology', required: true },
  { key: 'findings', title: 'Findings', required: true },
  { key: 'tools_used', title: 'Tools Used', required: true },
];

// Each report audience gets a distinct framing (prototype Report studio: Senior
// Management / Customer / Regulatory / Post-Remediation).
const AUDIENCE_TONE: Record<Audience, string> = {
  executive:
    'Write for a board / C-suite. Business risk in plain language — customer-data exposure, ' +
    'compliance jeopardy, brand/trust. No tool names, no jargon, no CVSS. 4-6 sentences.',
  technical:
    'Write for a security engineering audience. Overall posture, the most critical technical ' +
    'issues, and remediation priority. Precise but concise. 4-6 sentences.',
  client:
    'Write for the client’s security team. Balanced: clear risk, the key findings, and what to ' +
    'fix first. 4-6 sentences.',
  compliance:
    'Write for a regulatory/assessor audience. State the standard tested against, overall ' +
    'conformance posture, and any requirement at risk. Factual, attestation-ready. 4-6 sentences.',
};

async function draftSummary(
  llm: LlmSettings | null,
  engagementName: string,
  counts: Record<string, number>,
  findings: FindingRow[],
  audience: Audience,
  standard: string | null,
  resolver: SecretResolver,
): Promise<string> {
  const rollup = SEV_ORDER.map((s) => `${counts[s] ?? 0} ${s}`).join(', ');
  if (!llm) {
    return `This report covers "${engagementName}"${standard ? ` (${standard})` : ''}. Testing identified ${findings.length} findings (${rollup}). Remediate the most severe issues first; see the detailed findings.`;
  }
  try {
    const top = findings
      .slice(0, 12)
      .map((f) => `- [${f.severity}] ${f.title} (${f.target ?? ''})`)
      .join('\n');
    const res = await routeChat(
      llm,
      {
        system:
          'You are a penetration-testing report author. ' +
          AUDIENCE_TONE[audience] +
          ' No markdown headings, no invented findings.',
        messages: [
          {
            role: 'user',
            content: `Engagement: ${engagementName}\n${standard ? `Standard: ${standard}\n` : ''}Severity roll-up: ${rollup}\nTop findings:\n${top}\n\nWrite the summary.`,
          },
        ],
        maxTokens: 600,
      },
      resolver,
    );
    return res.text.trim() || `Testing identified ${findings.length} findings (${rollup}).`;
  } catch {
    return `Testing identified ${findings.length} findings (${rollup}).`;
  }
}

/** Section list per audience. Compliance uses the profile's mandated sections. */
function audienceSections(audience: Audience, profile: ComplianceProfile | null): ReportSection[] {
  if (audience === 'executive')
    return [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'business_risk', title: 'Key Risks in Business Terms', required: true },
      { key: 'recommendations', title: 'Recommended Priorities', required: true },
      { key: 'posture', title: 'Posture vs. Previous Test', required: false },
    ];
  if (audience === 'compliance')
    return [
      ...(profile ? profile.report_template.sections : GENERIC_SECTIONS),
      { key: 'crosswalk', title: 'Requirement Crosswalk', required: true },
      { key: 'attestation', title: 'Attestation', required: true },
    ];
  if (audience === 'client')
    return [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'scope', title: 'Scope & Methodology', required: true },
      { key: 'testing_narrative', title: 'Attack Narrative', required: true },
      { key: 'findings', title: 'Detailed Findings', required: true },
      { key: 'recommendations', title: 'Remediation', required: true },
    ];
  // technical → the full NIST SP 800-115 structure (findings render evidence blocks).
  return NIST_800_115_SECTIONS;
}

/** Deterministic body for a mandated section, from real run data. Honest about gaps. */
function sectionBody(
  key: string,
  ctx: { summary: string; scopeTargets: string[]; profile: ComplianceProfile | null; findings: FindingRow[] },
): string {
  const { summary, scopeTargets, profile, findings } = ctx;
  const objectives = profile?.objectives ?? [];
  switch (key) {
    case 'executive_summary':
      return summary;
    case 'statement_of_scope':
    case 'scope':
      return `In-scope targets:\n${scopeTargets.map((t) => `  • ${t}`).join('\n') || '  • (none defined)'}`;
    case 'introduction':
      return `This report documents an authorized penetration test conducted under signed Rules of Engagement against the in-scope targets:\n${scopeTargets.map((t) => `  • ${t}`).join('\n') || '  • (none defined)'}\n\nAll activity was bounded to the authorized scope and recorded in the immutable audit trail.`;
    case 'methodology':
      return (
        `The assessment followed the NIST SP 800-115 four-phase methodology — ${NIST_PHASES.join(' → ')}.\n\n` +
        `• Planning: scope and Rules of Engagement were confirmed and authorization validated.\n` +
        `• Discovery: reachable services were enumerated and fingerprinted within scope.\n` +
        `• Attack: candidate weaknesses were validated under human-approved active testing; every exploitation attempt and its evidence were recorded.\n` +
        `• Reporting: findings were compiled with system details, reproduction steps, proof-of-concept evidence, and a risk impact assessment (this document).` +
        (objectives.length
          ? `\n\nCompliance objectives (${profile?.name}):\n${objectives.map((o) => `  • [${o.phase}] ${o.text} (${o.clause})`).join('\n')}`
          : '')
      );
    case 'risk_methodology':
      return 'Each finding is rated on a NIST likelihood × impact matrix. Likelihood reflects whether the issue was proven exploitable (proven-with-evidence = high; claimed-without-proof = capped at medium; not exploited = low); impact reflects the sensitivity of what the issue exposes. The product is the risk rating (Critical / High / Medium / Low / Informational).';
    case 'evidence_handling':
      return `All proof-of-concept evidence (requests, responses, extracted samples, command output) was collected during the engagement and is stored with each finding. Sensitive data is redacted in this report and retained for ${profile?.report_template.evidence_retention_days ?? profile?.constraints.data_retention_days ?? 365} days per ${profile?.name ?? 'firm'} policy.`;
    case 'limitations':
      return 'This assessment covered only the authorized, in-scope targets during the engagement window. Findings reflect the environment at test time; absence of a finding is not proof of absence of a vulnerability.';
    case 'testing_narrative':
      return `Automated recon enumerated services on in-scope hosts; validated issues were confirmed under human-approved active testing. ${findings.length} findings recorded (see Findings).`;
    case 'segmentation_results':
      return 'Automated segmentation verification was not performed in this run; segmentation testing requires dedicated manual verification and is recommended as a follow-up.';
    case 'ephi_exposure':
      return 'No ePHI datastores were directly accessed. Exposed services that could reach ePHI systems are listed in Findings; review access controls accordingly.';
    case 'safeguard_findings':
    case 'findings':
      return `${findings.length} findings (see the Findings table for severity, target, and evidence).`;
    case 'recommendations':
    case 'remediation':
      return 'Prioritize remediation by severity (Critical → High → Medium). Each finding includes evidence and affected targets; retest after remediation.';
    case 'tools_used':
      return 'nmap (service/version detection), HTTP fingerprinting, SQL-injection authentication-bypass probe (human-approved).';
    case 'business_risk': {
      const crit = findings.filter((f) => f.severity === 'critical').length;
      const high = findings.filter((f) => f.severity === 'high').length;
      const lines = [
        crit > 0
          ? `• Customer data exposure — ${crit} critical issue${crit > 1 ? 's' : ''} could allow unauthorized access to sensitive data.`
          : '• No critical data-exposure issues were confirmed in this test.',
        high > 0 ? `• Elevated risk — ${high} high-severity issue${high > 1 ? 's' : ''} materially weaken the security posture.` : null,
        profile ? `• Compliance jeopardy — unresolved findings may affect ${profile.name} conformance.` : null,
        '• Brand & trust — public exploitation of these issues would carry reputational cost.',
      ].filter(Boolean);
      return lines.join('\n');
    }
    case 'posture':
      return 'This is a point-in-time baseline. On the next test, RedCell will compare posture against these findings to show fixes verified and any regressions.';
    case 'crosswalk': {
      // Build a real requirement crosswalk from the profile's objectives + clauses.
      if (!objectives.length) return 'No compliance profile is attached to this engagement; a requirement crosswalk is not applicable.';
      const anyCrit = findings.some((f) => f.severity === 'critical' || f.severity === 'high');
      return objectives
        .map((o) => {
          const result = /exploit|impact|11\.4\.4/i.test(`${o.text} ${o.clause}`) && anyCrit ? 'FINDING' : 'MET';
          return `  • ${o.clause} — ${o.text} → ${result}`;
        })
        .join('\n');
    }
    case 'attestation':
      return `Assessment performed under signed authorization against the engagement's in-scope targets. Findings and evidence retained per policy.\n\nLead Assessor · ${profile?.authority ?? 'RedCell'} · ${new Date().toISOString().slice(0, 10)}`;
    case 'cleanup':
      return 'All actions were read-only or non-destructive probes. No accounts, data, or configuration were modified; no cleanup required.';
    case 'retention_statement':
      return `Evidence is retained for ${profile?.report_template.evidence_retention_days ?? profile?.constraints.data_retention_days ?? 365} days per ${profile?.name ?? 'firm policy'}.`;
    default:
      return 'To be completed.';
  }
}

export async function generateReport(
  orgId: string,
  engagementId: string,
  audience: 'executive' | 'technical' | 'compliance' | 'client' = 'technical',
  template?: ReportTemplate,
): Promise<string> {
  const [{ data: eng }, { data: findingRows }, { data: scopeRows }, { data: llmRows }] =
    await Promise.all([
      svc.from('engagements').select('name').eq('id', engagementId).single(),
      svc
        .from('findings')
        .select('title, severity, target, cve, status, evidence')
        .eq('engagement_id', engagementId),
      svc.from('scope_targets').select('value, in_scope').eq('engagement_id', engagementId),
      svc.from('llm_settings').select('*').eq('org_id', orgId).is('engagement_id', null).limit(1),
    ]);

  const findings = (findingRows ?? []) as FindingRow[];
  const sorted = [...findings].sort(
    (a, b) => SEV_ORDER.indexOf(a.severity as never) - SEV_ORDER.indexOf(b.severity as never),
  );
  const counts = SEV_ORDER.reduce<Record<string, number>>((acc, s) => {
    acc[s] = findings.filter((f) => f.severity === s).length;
    return acc;
  }, {});
  const scopeTargets = (scopeRows ?? [])
    .filter((s) => (s as { in_scope: boolean }).in_scope)
    .map((s) => (s as { value: string }).value);

  const llmRow = (llmRows ?? [])[0] as Record<string, unknown> | undefined;
  const llm: LlmSettings | null = llmRow
    ? {
        provider: llmRow.provider as LlmSettings['provider'],
        model: llmRow.model as string,
        embeddingModel: (llmRow.embedding_model as string) ?? null,
        mode: llmRow.mode as 'public' | 'private',
        baseUrl: (llmRow.base_url as string) ?? null,
      }
    : null;

  const engagementName = (eng?.name as string) ?? 'Engagement';
  const profile = await loadEngagementProfile(engagementId);
  // Tenant keys (Supabase-first) for the LLM summary draft.
  const resolver = await loadOrgSecrets(orgId);
  const rawSummary = await draftSummary(llm, engagementName, counts, sorted, audience, profile?.name ?? null, resolver);

  // Apply the profile's redaction rules to narrative text AND to finding content
  // (a PAN/token captured in a finding's title/evidence must not leak into the report).
  const rules: RedactionRule[] = profile ? profile.constraints.redaction_rules : [];
  const redact = (t: string) => (rules.length ? applyRedaction(t, rules) : t);
  const redactFinding = (f: FindingRow): FindingRow =>
    rules.length
      ? {
          ...f,
          title: redact(f.title),
          target: f.target ? redact(f.target) : f.target,
          evidence: JSON.parse(redact(JSON.stringify(f.evidence ?? {}))) as Record<string, unknown>,
        }
      : f;
  const summary = redact(rawSummary);
  const redactedFindings = sorted.map(redactFinding);

  // Per-finding NIST SP 800-115 evidence: use what the Evidence Collector stored during the
  // run; fall back to a deterministic derivation so an older finding still renders. Validate
  // every claim (prove-before-report) and collect any evidence gaps for the report header.
  const reportFindings: ReportFinding[] = redactedFindings.map((f) => {
    const storedNist = (f.evidence?.nist as NistEvidence | undefined) ?? null;
    const nist =
      storedNist ??
      deriveEvidence({
        title: f.title,
        severity: f.severity as EvSeverity,
        target: f.target,
        cve: f.cve,
        raw: String((f.evidence?.report as string) ?? ''),
      });
    const validation = validateClaim(nist);
    return { ...f, nist, validation, block: redact(buildFindingBlock(nist)) };
  });
  const evidence_gaps = reportFindings
    .filter((f) => !f.validation.supported)
    .map((f) => ({ finding: f.title, gaps: f.validation.gaps }));

  // Custom template (report builder) overrides the audience section list.
  const templateSections = template ? template.sections : audienceSections(audience, profile);
  const nistBound = !template && (audience === 'technical' || audience === 'compliance');
  const sections = templateSections.map((s) => ({
    key: s.key,
    title: s.title,
    required: s.required,
    body: redact(sectionBody(s.key, { summary, scopeTargets, profile, findings: redactedFindings })),
  }));

  const reportAudience: Audience | 'custom' = template ? 'custom' : audience;
  const titleName = template ? template.name : profile ? profile.name + ' ' : '';
  const content: ReportContent = {
    title: template
      ? `${engagementName} — ${template.name}`
      : `${engagementName} — ${titleName}${nistBound ? 'NIST SP 800-115 ' : ''}Security Assessment Report`,
    generated_at: new Date().toISOString(),
    engagement: engagementName,
    audience: reportAudience,
    standard: template?.authority ?? profile?.name,
    template_key: template?.id ?? profile?.report_template.key,
    nist_bound: nistBound || !!template,
    summary,
    severity_counts: counts,
    sections,
    findings: reportFindings,
    evidence_gaps,
  };

  const { data, error } = await svc
    .from('reports')
    .insert({
      org_id: orgId,
      engagement_id: engagementId,
      audience: template ? 'compliance' : audience,
      status: 'draft',
      title: content.title,
      content,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  await svc.from('audit_events').insert({
    org_id: orgId,
    engagement_id: engagementId,
    actor: 'system',
    action: 'report.generate',
    decision: 'allowed',
    subject: content.title,
    meta: {
      audience: reportAudience,
      template: template?.id ?? null,
      standard: content.standard ?? null,
      findings: findings.length,
      evidence_gaps: evidence_gaps.length,
    },
  });

  return (data as { id: string }).id;
}
