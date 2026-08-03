/**
 * NIST SP 800-115 evidence model. The guide requires, for every finding, a
 * "comprehensive description of each vulnerability found, including system details, steps
 * taken to exploit them, proof-of-concept evidence, and a risk impact assessment." This
 * module is the schema those pieces are collected into DURING the engagement and the
 * definition of a report that is *bound* to that standard. See docs/EVIDENCE-AND-REPORTING.md.
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type Likelihood = 'high' | 'medium' | 'low';
export type Impact = 'high' | 'medium' | 'low';
export type RiskRating = 'critical' | 'high' | 'medium' | 'low' | 'informational';

export interface EvidenceArtifact {
  /** What kind of proof this is. */
  kind: 'request' | 'response' | 'command-output' | 'screenshot' | 'data-sample' | 'log';
  label: string;
  /** Inline content (sanitized/redacted) OR a storage ref for large/binary artifacts. */
  content?: string;
  ref?: string;
}

/** The five NIST-mandated pieces of evidence, per finding. */
export interface NistEvidence {
  /** System details — the affected asset. */
  system: {
    target: string;
    service?: string;
    port?: number;
    version?: string;
    os?: string;
  };
  /** Comprehensive vulnerability description. */
  vulnerability: {
    name: string;
    description: string;
    cwe?: string;
    cve?: string;
    cvss?: number;
    category?: string;
  };
  /** Steps taken to exploit — the reproduction the report must show if it claims exploitation. */
  exploitation: {
    attempted: boolean;
    succeeded: boolean;
    steps: string[];
  };
  /** Proof-of-concept evidence backing every claim. */
  poc: {
    request?: string;
    response?: string;
    sample?: string;
    notes?: string;
    artifacts: EvidenceArtifact[];
  };
  /** Risk impact assessment (NIST likelihood × impact). */
  risk: {
    likelihood: Likelihood;
    impact: Impact;
    rating: RiskRating;
    rationale: string;
  };
  remediation?: string;
  collectedAt?: string;
  /** The pipeline step/agent that assembled this evidence. */
  collector?: string;
}

/**
 * NIST SP 800-115 report structure. `evidenceBound: true` sections must render from the
 * collected `NistEvidence` (not prose) — this is what makes the report *bound* to the
 * standard rather than merely styled like it.
 */
export interface NistSection {
  key: string;
  title: string;
  required: boolean;
  /** When true the section renders structured evidence, not free text. */
  evidenceBound?: boolean;
}

export const NIST_800_115_SECTIONS: NistSection[] = [
  { key: 'executive_summary', title: 'Executive Summary', required: true },
  { key: 'introduction', title: 'Introduction & Scope', required: true },
  { key: 'methodology', title: 'Assessment Methodology (NIST SP 800-115)', required: true },
  { key: 'limitations', title: 'Statement of Limitations', required: true },
  { key: 'findings', title: 'Findings & Evidence', required: true, evidenceBound: true },
  { key: 'risk_methodology', title: 'Risk Rating Methodology', required: true },
  { key: 'recommendations', title: 'Recommendations', required: true },
  { key: 'conclusion', title: 'Conclusion', required: false },
  { key: 'evidence_handling', title: 'Evidence Handling & Retention', required: true },
];

/** The four NIST SP 800-115 phases — named in the methodology section. */
export const NIST_PHASES = ['Planning', 'Discovery', 'Attack', 'Reporting'] as const;

const SEV_TO_IMPACT: Record<Severity, Impact> = {
  critical: 'high',
  high: 'high',
  medium: 'medium',
  low: 'low',
  info: 'low',
};

const MATRIX: Record<Likelihood, Record<Impact, RiskRating>> = {
  high: { high: 'critical', medium: 'high', low: 'medium' },
  medium: { high: 'high', medium: 'medium', low: 'low' },
  low: { high: 'medium', medium: 'low', low: 'informational' },
};

/**
 * NIST-style risk impact assessment. Likelihood is driven by whether exploitation actually
 * succeeded (a proven, exploitable issue is high-likelihood); impact by severity. A finding
 * that only *claims* exploitation without proof is capped at medium likelihood.
 */
export function assessRisk(
  severity: Severity,
  opts: { exploitSucceeded?: boolean; hasProof?: boolean } = {},
): NistEvidence['risk'] {
  const impact = SEV_TO_IMPACT[severity] ?? 'low';
  const likelihood: Likelihood = opts.exploitSucceeded && opts.hasProof ? 'high' : opts.exploitSucceeded ? 'medium' : 'low';
  const rating = MATRIX[likelihood][impact];
  const rationale =
    `Likelihood ${likelihood} (${opts.exploitSucceeded ? (opts.hasProof ? 'exploitation proven with evidence' : 'exploitation claimed, proof incomplete') : 'not exploited in this test'}), ` +
    `impact ${impact} (severity ${severity}). NIST risk = ${rating}.`;
  return { likelihood, impact, rating, rationale };
}
