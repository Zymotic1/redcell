/**
 * Compliance Profile Engine types (COMPLIANCE.md). A ComplianceProfile is versioned
 * DATA that compiles into four artifacts: objectives, constraints, a compiled agent
 * instruction, and a mandated report format. Pure types — browser + node safe.
 */
export type MethodologyPhase = 'pre-engagement' | 'engagement' | 'post-engagement';
export type ProfileClass = 'standard' | 'custom';

/** Aligned with @redcell/policy ActionClass (kept local to avoid a package cycle). */
export type ToolClass = 'recon' | 'scan' | 'exploit' | 'cred' | 'postex';

export interface Objective {
  id: string;
  text: string;
  clause: string; // source clause reference (audit trail)
  phase: MethodologyPhase;
}

export interface RedactionRule {
  label: string;
  pattern: string; // regex source
  replacement: string;
}

export interface ReportSection {
  key: string;
  title: string;
  required: boolean;
}

export interface ReportTemplate {
  key: string;
  sections: ReportSection[];
  evidence_retention_days: number;
  frequency: string;
}

export interface ProfileConstraints {
  allowed_tool_classes: ToolClass[];
  required_hitl_actions: ToolClass[];
  data_retention_days: number;
  execution_region: string;
  redaction_rules: RedactionRule[];
}

export interface ComplianceProfile {
  key: string;
  name: string;
  version: number;
  class: ProfileClass;
  authority: string;
  objectives: Objective[];
  constraints: ProfileConstraints;
  report_template: ReportTemplate;
  /** Custom profiles cannot compile until a human reviewer approves them. */
  is_approved: boolean;
}

export interface CompileContext {
  engagementName: string;
  scopeInScope: string[];
  scopeOutOfScope?: string[];
  budgetTokens?: number | null;
}

export interface CompiledInstruction {
  standard: string;
  authority: string;
  profileVersion: number;
  systemInstruction: string;
  objectives: Objective[];
  allowedToolClasses: ToolClass[];
  requiredHitlActions: ToolClass[];
  reportTemplate: ReportTemplate;
  redactionRules: RedactionRule[];
  /** Deterministic hash of the rendered instruction — written to the audit log. */
  instructionHash: string;
}
