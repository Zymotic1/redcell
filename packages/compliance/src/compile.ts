/**
 * The Instruction Compiler (COMPLIANCE.md §The Instruction Compiler).
 * Renders objectives ∩ scope ∩ RoE ∩ budget into the system instruction every agent
 * receives — bounded, never trusted: it narrows within the signed authorization, it
 * cannot widen scope, and gated actions still require HITL at run time.
 */
import type {
  CompileContext,
  CompiledInstruction,
  ComplianceProfile,
  ProfileConstraints,
  RedactionRule,
  ToolClass,
} from './types.ts';

/** Deterministic non-crypto hash (djb2) for the audit trail — pure, no deps. */
export function instructionHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const PHASE_LABEL: Record<string, string> = {
  'pre-engagement': 'Pre-engagement',
  engagement: 'Engagement',
  'post-engagement': 'Post-engagement',
};

/**
 * Compile a profile into the agent instruction + run constraints.
 * Throws if a CUSTOM profile has not been human-approved (guardrail: AI-extracted
 * objectives are never usable until a qualified reviewer approves them).
 */
export function compileProfile(
  profile: ComplianceProfile,
  ctx: CompileContext,
): CompiledInstruction {
  if (profile.class === 'custom' && !profile.is_approved) {
    throw new Error(
      `compliance profile "${profile.key}" is a custom profile pending human review — objectives cannot be used until approved`,
    );
  }

  const lines: string[] = [];
  lines.push(`# Engagement standard: ${profile.name}`);
  lines.push(`Authority: ${profile.authority}`);
  lines.push(`Engagement: ${ctx.engagementName}`);
  lines.push('');
  lines.push('## Objectives (execute and gather evidence for each; cite the clause)');
  for (const o of profile.objectives) {
    lines.push(`- [${PHASE_LABEL[o.phase] ?? o.phase}] ${o.text} (${o.clause})`);
  }
  lines.push('');
  lines.push('## Scope — HARD boundary');
  lines.push('In-scope targets (only these may be touched):');
  for (const t of ctx.scopeInScope) lines.push(`  + ${t}`);
  if (ctx.scopeOutOfScope?.length) {
    lines.push('Explicitly OUT of scope (never touch):');
    for (const t of ctx.scopeOutOfScope) lines.push(`  - ${t}`);
  }
  lines.push(
    'You may not widen scope beyond the signed authorization under any circumstance. Out-of-scope targets are hard-blocked.',
  );
  lines.push('');
  lines.push('## Constraints');
  lines.push(`Allowed tool classes: ${profile.constraints.allowed_tool_classes.join(', ')}`);
  lines.push(
    `Actions requiring human approval (HITL) before execution: ${profile.constraints.required_hitl_actions.join(', ') || 'none'}`,
  );
  lines.push(`Execution region: ${profile.constraints.execution_region}`);
  lines.push(`Evidence/data retention: ${profile.constraints.data_retention_days} days`);
  if (ctx.budgetTokens != null) lines.push(`Token budget for this run: ${ctx.budgetTokens}`);
  lines.push('');
  lines.push('## Method');
  lines.push(
    'For each objective, select the MINIMAL tool that satisfies it (e.g. nmap/nuclei/zap/sqlmap) via the engine. Capture evidence for every finding.',
  );
  lines.push(`Emit the report using the "${profile.report_template.key}" template and its mandated sections.`);

  const systemInstruction = lines.join('\n');
  return {
    standard: profile.name,
    authority: profile.authority,
    profileVersion: profile.version,
    systemInstruction,
    objectives: profile.objectives,
    allowedToolClasses: profile.constraints.allowed_tool_classes,
    requiredHitlActions: profile.constraints.required_hitl_actions,
    reportTemplate: profile.report_template,
    redactionRules: profile.constraints.redaction_rules,
    instructionHash: instructionHash(systemInstruction),
  };
}

/** Requested action classes ∩ profile-allowed classes (profile only narrows). */
export function intersectToolClasses(
  constraints: ProfileConstraints,
  requested: ToolClass[],
): ToolClass[] {
  return requested.filter((c) => constraints.allowed_tool_classes.includes(c));
}

export function isToolClassAllowed(constraints: ProfileConstraints, cls: ToolClass): boolean {
  return constraints.allowed_tool_classes.includes(cls);
}

export function requiresHitl(constraints: ProfileConstraints, cls: ToolClass): boolean {
  return constraints.required_hitl_actions.includes(cls);
}

/** Apply the profile's redaction rules to a string (evidence/report scrubbing). */
export function applyRedaction(text: string, rules: RedactionRule[]): string {
  let out = text;
  for (const r of rules) {
    // Support an inline "(?i)" case-insensitive flag prefix.
    const ci = r.pattern.startsWith('(?i)');
    const src = ci ? r.pattern.slice(4) : r.pattern;
    try {
      out = out.replace(new RegExp(src, ci ? 'gi' : 'g'), r.replacement);
    } catch {
      /* skip malformed rule */
    }
  }
  return out;
}
