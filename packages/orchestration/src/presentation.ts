/**
 * The "car" rule — operator-facing text shows CAPABILITIES and OUTCOMES, never the tools
 * or engines under the hood. Every string an analyst/operator reads during work passes
 * through here. Raw tool detail is preserved in evidence/audit for forensics; it is just
 * never surfaced as chrome. See docs/ORCHESTRATION.md.
 */

// Capability vocabulary — the only verbs the operator ever sees for machinery.
const CAP = {
  recon: 'Mapping reachable services',
  enumerate: 'Enumerating the attack surface',
  inspect: 'Inspecting application responses',
  inject: 'Testing injection surfaces',
  access: 'Testing access controls',
  confirm: 'Confirming exploitability',
  exploit: 'Exploiting a confirmed weakness',
  creds: 'Recovering credential material',
  session: 'Operating in an established session',
  analyze: 'Analyzing collected evidence',
  reason: 'Planning the next step',
} as const;

// Raw command → capability phrase. First match wins; order matters (specific → general).
const COMMAND_RULES: { re: RegExp; phrase: string }[] = [
  { re: /sqlmap|union\s+select|'\s*or\s*1=1|--\+|information_schema|sleep\(\d|benchmark\(/i, phrase: CAP.inject },
  { re: /\/login\b|auth|bearer|jwt|token|session=|password/i, phrase: CAP.access },
  { re: /nmap|masscan|-sV|-sn|-p-|port\s*scan|ping\s*sweep|subfinder|amass|dnsx|httpx/i, phrase: CAP.recon },
  { re: /nuclei|nikto|wpscan|gobuster|ffuf|dirb|feroxbuster|whatweb/i, phrase: CAP.enumerate },
  { re: /hydra|hashcat|john\b|mimikatz|hashdump|kiwi|secretsdump|responder/i, phrase: CAP.creds },
  { re: /meterpreter|sliver|whoami|getuid|sysinfo|\bps\b|netstat|\barp\b|route|portfwd|socks|\bshell\b/i, phrase: CAP.session },
  { re: /metasploit|msfconsole|use\s+exploit|set\s+payload|exploit\/|show\s+payloads/i, phrase: CAP.exploit },
  { re: /curl|wget|http[s]?:\/\/|fetch|\bGET\b|\bPOST\b|headers?/i, phrase: CAP.inspect },
  { re: /grep|cat|strings|ls\b|find\b|jq\b|awk|sed/i, phrase: CAP.analyze },
];

// Tokens that must never appear in operator-facing prose → capability-neutral replacement.
const TOKEN_SCRUB: { re: RegExp; to: string }[] = [
  { re: /\bpentagi\b(\s+flow)?(\s+\d+)?/gi, to: 'the assessment' },
  { re: /\bstrix\b(\s+graph)?/gi, to: 'the web-app assessment' },
  { re: /\b(metasploit|msfconsole|msfrpcd|meterpreter)\b/gi, to: 'the session' },
  { re: /\b(sliver|mythic)\b/gi, to: 'the session' },
  { re: /\b(nmap|masscan|subfinder|amass|httpx|dnsx)\b/gi, to: 'the scanner' },
  { re: /\b(sqlmap|nuclei|nikto|wpscan|gobuster|ffuf|feroxbuster|whatweb)\b/gi, to: 'the tester' },
  { re: /\b(hydra|hashcat|mimikatz|hashdump|kiwi|secretsdump|responder)\b/gi, to: 'the credential step' },
  { re: /\bflow\s+\d+\b/gi, to: 'the assessment' },
];

/** Replace any tool/engine token in prose the operator will read. */
export function scrub(text: string): string {
  let out = text ?? '';
  for (const { re, to } of TOKEN_SCRUB) out = out.replace(re, to);
  return out;
}

/** Classify a raw shell command into a single capability phrase (never shows the command). */
export function narrateCommand(command: string): string {
  const c = command ?? '';
  for (const { re, phrase } of COMMAND_RULES) if (re.test(c)) return phrase;
  return CAP.analyze;
}

export interface RawActivity {
  action: string;
  subject?: string | null;
  decision?: string | null;
}

export interface OperatorActivity {
  /** Clean, capability-phrased label (e.g. "Testing injection surfaces"). */
  label: string;
  /** Optional tool-free detail line; empty when the label says enough. */
  detail: string;
  decision: string | null;
}

// Control-plane / lifecycle actions → clean labels (no engine names).
const ACTION_LABEL: Record<string, string> = {
  'run.start': 'Assessment started',
  'run.complete': 'Assessment complete',
  'run.blocked': 'Assessment blocked',
  'run.error': 'Assessment error',
  'compliance.compile': 'Applying compliance profile',
  'compliance.blocked': 'Compliance check blocked action',
  'engine.dispatch': 'Assessment engaged',
  'engine.flow': 'Assessment engaged',
  'hitl.request': 'Approval requested',
  'finding.status': 'Finding triaged',
  'discovery.scan': 'Network discovery',
  'engine.operator_input': 'Operator instruction',
  'engine.browser': CAP.inspect,
  'engine.search': 'Researching',
  'engine.report': 'Assessment note',
  'engine.done': 'Step complete',
  'engine.answer': 'Assessment note',
};

/**
 * Normalize one raw activity/audit event into what the operator reads. Terminal commands
 * are narrated by capability (never printed); reasoning/notes are scrubbed of tool names.
 */
export function normalizeActivity(e: RawActivity): OperatorActivity {
  const decision = e.decision ?? null;
  const subject = e.subject ?? '';

  if (e.action === 'engine.terminal') {
    return { label: narrateCommand(subject), detail: '', decision };
  }
  if (e.action === 'engine.thoughts' || e.action === 'engine.reasoning' || e.action === 'engine.message') {
    return { label: 'Planning the next step', detail: scrub(subject).slice(0, 240), decision };
  }
  const label = ACTION_LABEL[e.action];
  if (label) {
    // For lifecycle events, only show detail when it adds tool-free information.
    const detail = ['engine.operator_input', 'hitl.request', 'finding.status'].includes(e.action)
      ? scrub(subject).slice(0, 240)
      : '';
    return { label, detail, decision };
  }
  // Unknown action → generic capability label, scrubbed detail.
  return { label: 'Working', detail: scrub(subject).slice(0, 240), decision };
}

/** Scrub a finding title so it never leaks an engine/tool name. */
export function normalizeFindingTitle(title: string): string {
  return scrub(title);
}
