/**
 * M3 acceptance tests (BUILD-PLAN §4):
 *  - a profile compiles to the expected instruction + report template
 *  - custom-profile objectives cannot be used until approved
 *  - the PCI report emits the mandated §6 sections
 */
import { describe, expect, it } from 'vitest';
import {
  PCI_DSS,
  STARTER_PROFILES,
  applyRedaction,
  compileProfile,
  instructionHash,
  intersectToolClasses,
  isToolClassAllowed,
  requiresHitl,
  type ComplianceProfile,
} from './index.ts';

const ctx = {
  engagementName: 'Acme CDE Test',
  scopeInScope: ['10.88.12.226/32'],
  scopeOutOfScope: ['10.88.12.31'],
  budgetTokens: 500000,
};

describe('compileProfile', () => {
  it('renders the standard, objectives with clauses, and the hard scope boundary', () => {
    const c = compileProfile(PCI_DSS, ctx);
    expect(c.standard).toBe(PCI_DSS.name);
    expect(c.systemInstruction).toContain('PCI DSS 11.4');
    expect(c.systemInstruction).toContain('DSS 11.4.5'); // segmentation clause
    expect(c.systemInstruction).toContain('10.88.12.226/32'); // in-scope
    expect(c.systemInstruction).toContain('10.88.12.31'); // out-of-scope carve-out
    expect(c.systemInstruction).toContain('may not widen scope');
    expect(c.allowedToolClasses).toEqual(['recon', 'scan', 'exploit', 'cred']);
    expect(c.requiredHitlActions).toContain('exploit');
    expect(c.reportTemplate.key).toBe('pci-dss-6');
  });

  it('produces a stable instruction hash for the same inputs', () => {
    const a = compileProfile(PCI_DSS, ctx);
    const b = compileProfile(PCI_DSS, ctx);
    expect(a.instructionHash).toBe(b.instructionHash);
    expect(a.instructionHash).toBe(instructionHash(a.systemInstruction));
  });
});

describe('custom profile approval guardrail', () => {
  const custom: ComplianceProfile = {
    key: 'nj-gaming',
    name: 'NJ Gaming Systems Assessment',
    version: 1,
    class: 'custom',
    authority: 'N.J.A.C. 13:69D',
    objectives: [{ id: 'o1', text: 'Assess control X', clause: '13:69D-1.1', phase: 'engagement' }],
    constraints: {
      allowed_tool_classes: ['recon', 'scan'],
      required_hitl_actions: ['exploit'],
      data_retention_days: 365,
      execution_region: 'us',
      redaction_rules: [],
    },
    report_template: { key: 'nj', sections: [{ key: 'summary', title: 'Summary', required: true }], evidence_retention_days: 365, frequency: 'annual' },
    is_approved: false,
  };

  it('refuses to compile an unapproved custom profile', () => {
    expect(() => compileProfile(custom, ctx)).toThrow(/pending human review/i);
  });

  it('compiles once approved', () => {
    const approved = { ...custom, is_approved: true };
    expect(compileProfile(approved, ctx).standard).toBe('NJ Gaming Systems Assessment');
  });
});

describe('PCI report template — mandated §6 sections', () => {
  it('emits all nine §6 sections including segmentation results', () => {
    const keys = PCI_DSS.report_template.sections.map((s) => s.key);
    expect(keys).toEqual([
      'executive_summary',
      'statement_of_scope',
      'methodology',
      'limitations',
      'testing_narrative',
      'segmentation_results',
      'findings',
      'tools_used',
      'cleanup',
    ]);
    expect(PCI_DSS.report_template.evidence_retention_days).toBeGreaterThanOrEqual(365);
    expect(PCI_DSS.report_template.frequency).toMatch(/annual/i);
  });
});

describe('constraints narrow within the authorization ceiling', () => {
  it('intersects requested tool classes with the profile allow-list', () => {
    // HIPAA disallows postex; requesting it must be filtered out.
    const hipaa = STARTER_PROFILES.find((p) => p.key === 'hipaa')!;
    expect(intersectToolClasses(hipaa.constraints, ['recon', 'exploit', 'postex'])).toEqual([
      'recon',
      'exploit',
    ]);
    expect(isToolClassAllowed(hipaa.constraints, 'postex')).toBe(false);
    expect(requiresHitl(hipaa.constraints, 'exploit')).toBe(true);
  });
});

describe('redaction', () => {
  it('redacts payment card numbers and bearer tokens per PCI rules', () => {
    const out = applyRedaction('card 4111 1111 1111 1111 token=abcdef1234567890', PCI_DSS.constraints.redaction_rules);
    expect(out).not.toContain('4111 1111 1111 1111');
    expect(out).toContain('[REDACTED-PAN]');
    expect(out).toContain('[REDACTED]');
  });
});

describe('starter library', () => {
  it('ships PCI, HIPAA, NIST 800-115, and PTES, all approved standards', () => {
    expect(STARTER_PROFILES.map((p) => p.key)).toEqual([
      'pci-dss',
      'hipaa',
      'soc2-type-ii',
      'iso-27001',
      'nist-800-115',
      'ptes',
    ]);
    for (const p of STARTER_PROFILES) {
      expect(p.class).toBe('standard');
      expect(p.is_approved).toBe(true);
    }
  });
});
