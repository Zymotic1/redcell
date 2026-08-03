import type { ComplianceProfile } from './types.ts';

// Common redaction rules reused across profiles.
const PAN_RULE = {
  label: 'Payment card number (PAN)',
  pattern: '\\b(?:\\d[ -]?){13,19}\\b',
  replacement: '[REDACTED-PAN]',
};
const SECRET_RULE = {
  label: 'Bearer/token',
  pattern: '(?i)(authorization|token)["\\s:=]+[A-Za-z0-9._-]{12,}',
  replacement: '$1=[REDACTED]',
};

/**
 * PCI DSS — modeled on the PCI Penetration Testing Guidance v1.1 (maps to DSS 11.4).
 * Report format uses the §6 mandated sections; ≥12-month evidence retention;
 * annual + after-significant-change frequency (COMPLIANCE.md §Standard).
 */
export const PCI_DSS: ComplianceProfile = {
  key: 'pci-dss',
  name: 'PCI DSS 11.4 (Penetration Testing Guidance v1.1)',
  version: 1,
  class: 'standard',
  authority: 'PCI Penetration Testing Guidance v1.1 (maps to PCI DSS 11.4)',
  objectives: [
    { id: 'pci-scope', text: 'Confirm CDE scope and segmentation boundaries', clause: 'DSS §2 / 11.4.5', phase: 'pre-engagement' },
    { id: 'pci-ext-net', text: 'External network-layer penetration test of the CDE perimeter', clause: 'DSS 11.4.3', phase: 'engagement' },
    { id: 'pci-int-net', text: 'Internal network-layer penetration test within the CDE', clause: 'DSS 11.4.2', phase: 'engagement' },
    { id: 'pci-app', text: 'Application-layer penetration test of in-scope applications', clause: 'Guidance §3.2', phase: 'engagement' },
    { id: 'pci-seg', text: 'Segmentation testing to verify isolation of out-of-scope networks', clause: 'DSS 11.4.5', phase: 'engagement' },
    { id: 'pci-exploit', text: 'Exploit validated vulnerabilities and perform post-remediation retest', clause: 'DSS 11.4.4', phase: 'post-engagement' },
    { id: 'pci-report', text: 'Produce the §6 mandated report with evidence and retention', clause: 'Guidance §6', phase: 'post-engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit', 'cred'],
    required_hitl_actions: ['exploit', 'cred'],
    data_retention_days: 365,
    execution_region: 'default',
    redaction_rules: [PAN_RULE, SECRET_RULE],
  },
  report_template: {
    key: 'pci-dss-6',
    // The §6 mandated sections — exact to the guidance.
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'statement_of_scope', title: 'Statement of Scope', required: true },
      { key: 'methodology', title: 'Testing Methodology', required: true },
      { key: 'limitations', title: 'Statement of Limitations', required: true },
      { key: 'testing_narrative', title: 'Testing Narrative', required: true },
      { key: 'segmentation_results', title: 'Segmentation Test Results', required: true },
      { key: 'findings', title: 'Findings', required: true },
      { key: 'tools_used', title: 'Tools Used', required: true },
      { key: 'cleanup', title: 'Clean-up / Environment Restoration', required: true },
    ],
    evidence_retention_days: 365,
    frequency: 'annual + after any significant change',
  },
  is_approved: true,
};

export const HIPAA: ComplianceProfile = {
  key: 'hipaa',
  name: 'HIPAA Security Rule',
  version: 1,
  class: 'standard',
  authority: 'HIPAA Security Rule, 45 CFR §164.308(a)(1) & (a)(8)',
  objectives: [
    { id: 'hipaa-scope', text: 'Identify systems that create, receive, maintain, or transmit ePHI', clause: '§164.308(a)(1)', phase: 'pre-engagement' },
    { id: 'hipaa-tech', text: 'Evaluate technical safeguards (access, audit, integrity, transmission)', clause: '§164.312', phase: 'engagement' },
    { id: 'hipaa-ephi', text: 'Test for unauthorized ePHI exposure and access-control weaknesses', clause: '§164.312(a)', phase: 'engagement' },
    { id: 'hipaa-eval', text: 'Perform the periodic technical evaluation and document results', clause: '§164.308(a)(8)', phase: 'post-engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit'],
    required_hitl_actions: ['exploit', 'cred'],
    data_retention_days: 2190, // 6 years
    execution_region: 'us',
    redaction_rules: [SECRET_RULE],
  },
  report_template: {
    key: 'hipaa-eval',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'scope', title: 'Scope (ePHI Systems)', required: true },
      { key: 'methodology', title: 'Methodology', required: true },
      { key: 'ephi_exposure', title: 'ePHI Exposure Analysis', required: true },
      { key: 'safeguard_findings', title: 'Safeguard Findings', required: true },
      { key: 'remediation', title: 'Remediation Plan', required: true },
      { key: 'retention_statement', title: 'Evidence Retention Statement', required: true },
    ],
    evidence_retention_days: 2190,
    frequency: 'periodic + after significant environmental/operational change',
  },
  is_approved: true,
};

export const NIST_800_115: ComplianceProfile = {
  key: 'nist-800-115',
  name: 'NIST SP 800-115',
  version: 1,
  class: 'standard',
  authority: 'NIST SP 800-115 — Technical Guide to Information Security Testing',
  objectives: [
    { id: 'nist-plan', text: 'Planning: rules of engagement, scope, and objectives', clause: 'SP 800-115 §5', phase: 'pre-engagement' },
    { id: 'nist-discovery', text: 'Discovery: information gathering and vulnerability identification', clause: 'SP 800-115 §5.2', phase: 'engagement' },
    { id: 'nist-attack', text: 'Attack: gaining access, escalating, and validating vulnerabilities', clause: 'SP 800-115 §5.3', phase: 'engagement' },
    { id: 'nist-report', text: 'Reporting: document findings, risk, and mitigations', clause: 'SP 800-115 §5.4', phase: 'post-engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit', 'postex'],
    required_hitl_actions: ['exploit', 'postex'],
    data_retention_days: 365,
    execution_region: 'default',
    redaction_rules: [SECRET_RULE],
  },
  report_template: {
    key: 'nist-800-115',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'methodology', title: 'Methodology', required: true },
      { key: 'findings', title: 'Findings & Risk Ratings', required: true },
      { key: 'recommendations', title: 'Recommendations', required: true },
    ],
    evidence_retention_days: 365,
    frequency: 'as required by policy',
  },
  is_approved: true,
};

export const PTES: ComplianceProfile = {
  key: 'ptes',
  name: 'PTES (Penetration Testing Execution Standard)',
  version: 1,
  class: 'standard',
  authority: 'Penetration Testing Execution Standard',
  objectives: [
    { id: 'ptes-pre', text: 'Pre-engagement interactions and scoping', clause: 'PTES §1', phase: 'pre-engagement' },
    { id: 'ptes-intel', text: 'Intelligence gathering', clause: 'PTES §2', phase: 'engagement' },
    { id: 'ptes-threat', text: 'Threat modeling', clause: 'PTES §3', phase: 'engagement' },
    { id: 'ptes-vuln', text: 'Vulnerability analysis', clause: 'PTES §4', phase: 'engagement' },
    { id: 'ptes-exploit', text: 'Exploitation', clause: 'PTES §5', phase: 'engagement' },
    { id: 'ptes-post', text: 'Post-exploitation', clause: 'PTES §6', phase: 'engagement' },
    { id: 'ptes-report', text: 'Reporting', clause: 'PTES §7', phase: 'post-engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit', 'cred', 'postex'],
    required_hitl_actions: ['exploit', 'cred', 'postex'],
    data_retention_days: 180,
    execution_region: 'default',
    redaction_rules: [SECRET_RULE],
  },
  report_template: {
    key: 'ptes',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'technical_report', title: 'Technical Report', required: true },
      { key: 'findings', title: 'Findings', required: true },
      { key: 'remediation', title: 'Remediation', required: true },
    ],
    evidence_retention_days: 180,
    frequency: 'per engagement',
  },
  is_approved: true,
};

export const SOC2_TYPE_II: ComplianceProfile = {
  key: 'soc2-type-ii',
  name: 'SOC 2 Type II (Security / Common Criteria)',
  version: 1,
  class: 'standard',
  authority: 'AICPA Trust Services Criteria — Security (CC series)',
  objectives: [
    { id: 'soc2-cc6.1', text: 'Logical access controls restrict unauthorized access', clause: 'TSC CC6.1', phase: 'engagement' },
    { id: 'soc2-cc6.6', text: 'Boundary protection against external threats', clause: 'TSC CC6.6', phase: 'engagement' },
    { id: 'soc2-cc6.8', text: 'Prevent/detect unauthorized software and vulnerabilities', clause: 'TSC CC6.8', phase: 'engagement' },
    { id: 'soc2-cc7.1', text: 'Vulnerability detection and monitoring', clause: 'TSC CC7.1', phase: 'engagement' },
    { id: 'soc2-cc7.2', text: 'Security incident identification through testing', clause: 'TSC CC7.2', phase: 'engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit'],
    required_hitl_actions: ['exploit', 'cred', 'postex'],
    data_retention_days: 365,
    execution_region: 'default',
    redaction_rules: [SECRET_RULE],
  },
  report_template: {
    key: 'soc2-type-ii',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'scope', title: 'Scope & System Boundary', required: true },
      { key: 'methodology', title: 'Methodology', required: true },
      { key: 'crosswalk', title: 'Trust Services Criteria Conformance', required: true },
      { key: 'findings', title: 'Findings & Evidence', required: true },
      { key: 'recommendations', title: 'Recommendations', required: true },
      { key: 'attestation', title: 'Attestation', required: true },
    ],
    evidence_retention_days: 365,
    frequency: 'annual (Type II observation period)',
  },
  is_approved: true,
};

export const ISO_27001: ComplianceProfile = {
  key: 'iso-27001',
  name: 'ISO/IEC 27001:2022 (Annex A technical controls)',
  version: 1,
  class: 'standard',
  authority: 'ISO/IEC 27001:2022 Annex A / ISO 27002 controls',
  objectives: [
    { id: 'iso-a8.8', text: 'Management of technical vulnerabilities', clause: 'A.8.8', phase: 'engagement' },
    { id: 'iso-a8.9', text: 'Configuration and hardening verification', clause: 'A.8.9', phase: 'engagement' },
    { id: 'iso-a8.20', text: 'Network security controls', clause: 'A.8.20', phase: 'engagement' },
    { id: 'iso-a8.23', text: 'Web filtering / application access controls', clause: 'A.8.23', phase: 'engagement' },
    { id: 'iso-a5.7', text: 'Threat intelligence informing testing', clause: 'A.5.7', phase: 'pre-engagement' },
  ],
  constraints: {
    allowed_tool_classes: ['recon', 'scan', 'exploit'],
    required_hitl_actions: ['exploit', 'cred', 'postex'],
    data_retention_days: 365,
    execution_region: 'default',
    redaction_rules: [SECRET_RULE],
  },
  report_template: {
    key: 'iso-27001',
    sections: [
      { key: 'executive_summary', title: 'Executive Summary', required: true },
      { key: 'scope', title: 'Scope & Statement of Applicability', required: true },
      { key: 'methodology', title: 'Methodology', required: true },
      { key: 'crosswalk', title: 'Annex A Control Conformance', required: true },
      { key: 'findings', title: 'Findings & Evidence', required: true },
      { key: 'recommendations', title: 'Corrective Actions', required: true },
    ],
    evidence_retention_days: 365,
    frequency: 'annual + on significant change',
  },
  is_approved: true,
};

/** The built-in standard library (reference data, not tenant seed data). */
export const STARTER_PROFILES: ComplianceProfile[] = [
  PCI_DSS,
  HIPAA,
  SOC2_TYPE_II,
  ISO_27001,
  NIST_800_115,
  PTES,
];

export function starterProfile(key: string): ComplianceProfile | undefined {
  return STARTER_PROFILES.find((p) => p.key === key);
}
