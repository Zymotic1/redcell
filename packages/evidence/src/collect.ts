/**
 * Evidence collection. During the engagement, an LLM-driven Evidence Collector reads the
 * raw engine output per finding and structures it into `NistEvidence` (system, vulnerability,
 * exploitation steps, PoC, risk). `EVIDENCE_AGENT_PROMPT` defines that well-scoped agent;
 * `deriveEvidence` is the deterministic fallback and the schema the LLM output is validated
 * against. See docs/EVIDENCE-AND-REPORTING.md.
 */
import { assessRisk, type EvidenceArtifact, type NistEvidence, type Severity } from './nist.ts';

/** System instruction for the well-defined Evidence Collector agent. */
export const EVIDENCE_AGENT_PROMPT = [
  'You are the Evidence Collector for a penetration-testing platform. Your sole job is to read',
  'the raw output of an automated assessment for ONE finding and organize it into structured',
  'evidence that satisfies NIST SP 800-115. You never invent facts: every field must be grounded',
  'in the supplied raw output. If something was not demonstrated, mark it absent — do NOT claim',
  'exploitation that the raw output does not prove.',
  '',
  'Produce JSON with exactly these fields:',
  '- system: { target, service?, port?, version?, os? } — the affected asset.',
  '- vulnerability: { name, description, cwe?, cve?, cvss?, category? } — a comprehensive description.',
  '- exploitation: { attempted: bool, succeeded: bool, steps: string[] } — the exact ordered steps',
  '  actually taken. succeeded=true ONLY if the raw output shows the exploit worked.',
  '- poc: { request?, response?, sample?, notes?, artifacts: [{kind,label,content?}] } — the concrete',
  '  proof (request/response, extracted sample, command output). Redact secrets to a safe token.',
  '- risk: { likelihood, impact, rating, rationale } — a NIST likelihood×impact assessment.',
  '- remediation?: string.',
  'Return ONLY the JSON object.',
].join('\n');

export interface RawFinding {
  title: string;
  severity: Severity;
  target?: string | null;
  cve?: string | null;
  status?: string | null;
  /** The engine's markdown result + any captured tool output for this finding. */
  raw: string;
}

const IP_RE = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/;
const URL_RE = /https?:\/\/[^\s"'`)]+/;
const CWE_RE = /CWE-\d{1,5}/i;
const CVE_RE = /CVE-\d{4}-\d{4,7}/i;
const CVSS_RE = /CVSS[^0-9]{0,8}(\d{1,2}(?:\.\d)?)/i;

function firstParagraph(text: string): string {
  const p = text.split(/\n\s*\n/).map((s) => s.trim()).find((s) => s.length > 40 && !s.startsWith('#'));
  return (p ?? text.trim()).slice(0, 600);
}

/** Extract ordered reproduction steps from markdown (numbered list, "steps" section, or bullets). */
function extractSteps(text: string): string[] {
  const lines = text.split('\n');
  const steps: string[] = [];
  for (const raw of lines) {
    const l = raw.trim();
    const m = l.match(/^(?:\d+[.)]\s+|[-*]\s+)(.{6,})/);
    if (m && m[1]) steps.push(m[1].replace(/`/g, '').slice(0, 220));
  }
  return steps.slice(0, 12);
}

/** Pull PoC artifacts: HTTP request/response, fenced code blocks, extracted samples. */
function extractPoc(text: string): NistEvidence['poc'] {
  const artifacts: EvidenceArtifact[] = [];
  let request: string | undefined;
  let response: string | undefined;

  const reqM = text.match(/((?:GET|POST|PUT|DELETE|PATCH)\s+\/[^\n]+[\s\S]{0,400}?)(?=\n\s*\n|$)/);
  if (reqM) {
    request = reqM[1]!.trim().slice(0, 500);
    artifacts.push({ kind: 'request', label: 'HTTP request', content: request });
  }
  const respM = text.match(/(HTTP\/\d\.\d\s+\d{3}[\s\S]{0,400}?)(?=\n\s*\n|$)/);
  if (respM) {
    response = respM[1]!.trim().slice(0, 500);
    artifacts.push({ kind: 'response', label: 'HTTP response', content: response });
  }
  // Fenced code blocks → command output artifacts.
  const fences = [...text.matchAll(/```[\w-]*\n([\s\S]{10,500}?)```/g)];
  for (const f of fences.slice(0, 2)) artifacts.push({ kind: 'command-output', label: 'Output', content: f[1]!.trim().slice(0, 500) });

  return { request, response, artifacts };
}

/**
 * Deterministic evidence extraction — the fallback when the LLM collector is unavailable,
 * and the shape the LLM output is validated against. Conservative about exploitation: it
 * only marks `succeeded` when the raw output actually shows success language.
 */
export function deriveEvidence(f: RawFinding): NistEvidence {
  const raw = f.raw ?? '';
  const target = f.target ?? raw.match(URL_RE)?.[0] ?? raw.match(IP_RE)?.[0] ?? 'unspecified target';
  const portM = target.match(/:(\d{1,5})\b/);

  const succeeded =
    /\b(successful|succeeded|confirmed|bypassed|exploited|obtained|extracted|compromis|gained (?:access|admin))\b/i.test(raw) &&
    (f.severity === 'critical' || f.severity === 'high');
  const steps = extractSteps(raw);
  const poc = extractPoc(raw);
  const hasProof = poc.artifacts.length > 0 || !!poc.request || !!poc.response;

  return {
    system: {
      target: target.replace(/:\d+$/, ''),
      port: portM ? Number(portM[1]) : undefined,
      version: raw.match(/\b(?:v(?:ersion)?\s*)?(\d+\.\d+(?:\.\d+)?)\b/)?.[1],
    },
    vulnerability: {
      name: f.title,
      description: firstParagraph(raw) || f.title,
      cwe: raw.match(CWE_RE)?.[0]?.toUpperCase(),
      cve: (f.cve ?? raw.match(CVE_RE)?.[0])?.toUpperCase(),
      cvss: raw.match(CVSS_RE) ? Number(raw.match(CVSS_RE)![1]) : undefined,
      category: categorize(f.title + ' ' + raw),
    },
    exploitation: { attempted: succeeded || steps.length > 0, succeeded, steps },
    poc,
    risk: assessRisk(f.severity, { exploitSucceeded: succeeded, hasProof }),
    collectedAt: undefined, // stamped by the caller (packages are time-pure)
    collector: 'deterministic',
  };
}

function categorize(text: string): string | undefined {
  const t = text.toLowerCase();
  const map: [RegExp, string][] = [
    [/sql\s*injection|sqli/, 'Injection (SQL)'],
    [/xss|cross-site scripting/, 'Cross-Site Scripting'],
    [/auth(?:entication)? bypass|broken auth/, 'Broken Authentication'],
    [/idor|access control/, 'Broken Access Control'],
    [/ssrf/, 'Server-Side Request Forgery'],
    [/rce|remote code/, 'Remote Code Execution'],
    [/information disclosure|sensitive data|exposure/, 'Information Disclosure'],
    [/misconfig/, 'Security Misconfiguration'],
  ];
  for (const [re, label] of map) if (re.test(t)) return label;
  return undefined;
}
