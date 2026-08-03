/**
 * Evidence Collector — a well-scoped agent that, per finding, reads the raw engine output
 * and organizes it into NIST SP 800-115 structured evidence (system details, exploitation
 * steps, proof-of-concept, risk impact). It runs DURING the engagement (at finding-mapping
 * time) so the evidence is captured and stored, not reconstructed later. LLM-driven with a
 * deterministic fallback so it never fails a run. See docs/EVIDENCE-AND-REPORTING.md.
 */
import {
  EVIDENCE_AGENT_PROMPT,
  deriveEvidence,
  type NistEvidence,
  type RawFinding,
} from '@redcell/evidence';
import { envSecretResolver, type LlmSettings, type SecretResolver } from '@redcell/llm';
import { routeChat } from '../llm/router.ts';

const envResolver = envSecretResolver(process.env);

function extractJson(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return fence[1]!.trim();
  const brace = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return brace >= 0 && end > brace ? text.slice(brace, end + 1) : text;
}

/** Defensively merge the LLM's structured evidence over the deterministic baseline. */
function merge(base: NistEvidence, llm: Partial<NistEvidence>): NistEvidence {
  return {
    system: { ...base.system, ...(llm.system ?? {}) },
    vulnerability: { ...base.vulnerability, ...(llm.vulnerability ?? {}) },
    exploitation: {
      attempted: llm.exploitation?.attempted ?? base.exploitation.attempted,
      // Never let the LLM upgrade a claim the raw output didn't support past the baseline.
      succeeded: (llm.exploitation?.succeeded ?? false) && base.exploitation.succeeded,
      steps: (llm.exploitation?.steps?.length ? llm.exploitation.steps : base.exploitation.steps).slice(0, 12),
    },
    poc: {
      request: llm.poc?.request ?? base.poc.request,
      response: llm.poc?.response ?? base.poc.response,
      sample: llm.poc?.sample ?? base.poc.sample,
      notes: llm.poc?.notes,
      artifacts: (llm.poc?.artifacts?.length ? llm.poc.artifacts : base.poc.artifacts).slice(0, 6),
    },
    risk: base.risk, // risk is computed deterministically from severity + proof (auditable)
    remediation: llm.remediation ?? base.remediation,
    collectedAt: new Date().toISOString(),
    collector: 'evidence-agent',
  };
}

/**
 * Collect NIST evidence for one finding. LLM-structured when a provider is configured.
 * `resolver` supplies the tenant's keys (DB-first); defaults to env for callers that
 * don't have an org-scoped resolver.
 */
export async function collectEvidence(
  f: RawFinding,
  llm: LlmSettings | null,
  resolver: SecretResolver = envResolver,
): Promise<NistEvidence> {
  const base = deriveEvidence(f);
  if (!llm) return { ...base, collectedAt: new Date().toISOString(), collector: 'deterministic' };
  try {
    const res = await routeChat(
      llm,
      {
        system: EVIDENCE_AGENT_PROMPT,
        messages: [
          {
            role: 'user',
            content: `Finding: ${f.title}\nSeverity: ${f.severity}\nTarget: ${f.target ?? 'unknown'}\n\nRaw assessment output:\n${(f.raw ?? '').slice(0, 6000)}`,
          },
        ],
        maxTokens: 1200,
      },
      resolver,
    );
    const parsed = JSON.parse(extractJson(res.text)) as Partial<NistEvidence>;
    return merge(base, parsed);
  } catch {
    return { ...base, collectedAt: new Date().toISOString(), collector: 'deterministic' };
  }
}
