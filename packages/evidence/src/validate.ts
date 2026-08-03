/**
 * Prove-before-report + NIST-compliant rendering. `validateClaim` enforces that the report
 * never states something the collected evidence does not support (Phase C4): if a finding
 * claims exploitation, the NIST-mandated pieces — system details, exploitation steps, and
 * proof-of-concept — must be present. `buildFindingBlock` renders a finding exactly as NIST
 * SP 800-115 requires. See docs/EVIDENCE-AND-REPORTING.md.
 */
import type { NistEvidence } from './nist.ts';

export interface ClaimValidation {
  /** True when the evidence supports every claim the finding makes. */
  supported: boolean;
  /** Missing NIST-required pieces (empty when supported). */
  gaps: string[];
  /** Whether the finding asserts a successful exploit (the strict bar applies then). */
  claimsExploitation: boolean;
}

/**
 * Verify a finding's claims against its evidence. A finding that claims a successful exploit
 * must carry: an identified system, ≥1 exploitation step, at least one proof-of-concept
 * artifact, and a risk rating. Detection-only findings need a described system + a rating.
 */
export function validateClaim(evidence: NistEvidence): ClaimValidation {
  const gaps: string[] = [];
  const claimsExploitation = evidence.exploitation.succeeded;

  if (!evidence.system.target || evidence.system.target === 'unspecified target')
    gaps.push('system details (affected asset) not identified');
  if (!evidence.vulnerability.description) gaps.push('vulnerability description missing');
  if (!evidence.risk?.rating) gaps.push('risk impact assessment missing');

  if (claimsExploitation) {
    if (evidence.exploitation.steps.length === 0)
      gaps.push('claims exploitation but records no steps taken to exploit');
    const hasProof =
      evidence.poc.artifacts.length > 0 || !!evidence.poc.request || !!evidence.poc.response || !!evidence.poc.sample;
    if (!hasProof) gaps.push('claims exploitation but carries no proof-of-concept evidence');
  }

  return { supported: gaps.length === 0, gaps, claimsExploitation };
}

/** Render one finding as a NIST SP 800-115 evidence block (markdown). Honest about gaps. */
export function buildFindingBlock(evidence: NistEvidence): string {
  const v = validateClaim(evidence);
  const s = evidence.system;
  const vuln = evidence.vulnerability;
  const lines: string[] = [];

  lines.push(`### ${vuln.name} — ${evidence.risk.rating.toUpperCase()}`);
  const tags = [vuln.cwe, vuln.cve, vuln.cvss != null ? `CVSS ${vuln.cvss}` : null, vuln.category].filter(Boolean);
  if (tags.length) lines.push(`_${tags.join(' · ')}_`);
  lines.push('');

  lines.push('**System details.** ' + [
    s.target,
    s.service ? `service ${s.service}` : null,
    s.port ? `port ${s.port}` : null,
    s.version ? `version ${s.version}` : null,
    s.os ? `OS ${s.os}` : null,
  ].filter(Boolean).join(' · '));

  lines.push('');
  lines.push('**Description.** ' + vuln.description);

  lines.push('');
  if (evidence.exploitation.succeeded || evidence.exploitation.steps.length) {
    lines.push('**Steps taken to exploit.**');
    if (evidence.exploitation.steps.length) {
      evidence.exploitation.steps.forEach((st, i) => lines.push(`${i + 1}. ${st}`));
    } else {
      lines.push('_No reproduction steps were recorded for this finding._');
    }
  }

  const artifacts = evidence.poc.artifacts;
  const anyProof = artifacts.length || evidence.poc.request || evidence.poc.response || evidence.poc.sample;
  if (anyProof) {
    lines.push('');
    lines.push('**Proof-of-concept evidence.**');
    if (evidence.poc.request) lines.push('```\n' + evidence.poc.request + '\n```');
    if (evidence.poc.response) lines.push('```\n' + evidence.poc.response + '\n```');
    for (const a of artifacts) if (a.content) lines.push(`_${a.label}:_\n\n\`\`\`\n${a.content}\n\`\`\``);
    if (evidence.poc.sample) lines.push('_Extracted sample (redacted):_ ' + evidence.poc.sample);
  }

  lines.push('');
  lines.push(`**Risk impact assessment.** ${evidence.risk.rating.toUpperCase()} — ${evidence.risk.rationale}`);

  if (evidence.remediation) {
    lines.push('');
    lines.push('**Remediation.** ' + evidence.remediation);
  }

  // Prove-before-report: never let the narrative outrun the evidence.
  if (!v.supported) {
    lines.push('');
    lines.push(
      '> ⚠ **Evidence gap (per NIST SP 800-115):** ' +
        v.gaps.join('; ') +
        '. This finding is reported at a reduced-confidence level until the missing evidence is collected.',
    );
  }
  return lines.join('\n');
}
