import { describe, it, expect } from 'vitest';
import { assessRisk, deriveEvidence, validateClaim, buildFindingBlock } from './index.ts';

const SQLI_RAW = `## SQL Injection Authentication Bypass — Successful Execution

Successfully bypassed authentication on the login endpoint.

Steps:
1. Sent the payload ' OR 1=1-- in the email field
2. Received a 200 OK with a valid session token
3. Decoded the token to confirm the admin account

POST /rest/user/login HTTP/1.1
Content-Type: application/json

HTTP/1.1 200 OK
{"authentication":{"token":"REDACTED"}}
`;

describe('NIST risk assessment', () => {
  it('rates a proven critical exploit as critical risk', () => {
    const r = assessRisk('critical', { exploitSucceeded: true, hasProof: true });
    expect(r.rating).toBe('critical');
    expect(r.likelihood).toBe('high');
  });
  it('caps likelihood when exploitation is claimed without proof', () => {
    const r = assessRisk('critical', { exploitSucceeded: true, hasProof: false });
    expect(r.likelihood).toBe('medium');
  });
  it('rates a non-exploited info finding as informational/low', () => {
    const r = assessRisk('info', { exploitSucceeded: false });
    expect(['informational', 'low']).toContain(r.rating);
  });
});

describe('evidence collection', () => {
  it('extracts system, steps, and PoC from raw engine output', () => {
    const e = deriveEvidence({ title: 'SQL Injection Auth Bypass', severity: 'critical', target: 'http://10.88.12.226:3000/rest/user/login', raw: SQLI_RAW });
    expect(e.system.target).toContain('10.88.12.226');
    expect(e.exploitation.succeeded).toBe(true);
    expect(e.exploitation.steps.length).toBeGreaterThanOrEqual(3);
    expect(e.poc.request || e.poc.response || e.poc.artifacts.length).toBeTruthy();
    expect(e.vulnerability.category).toMatch(/injection/i);
    expect(e.risk.rating).toBe('critical');
  });

  it('does not mark exploitation succeeded without success language', () => {
    const e = deriveEvidence({ title: 'Reconnaissance', severity: 'info', target: '10.0.0.1', raw: 'Enumerated open ports and services.' });
    expect(e.exploitation.succeeded).toBe(false);
  });
});

describe('prove-before-report', () => {
  it('confirms a fully-evidenced exploit', () => {
    const e = deriveEvidence({ title: 'SQLi', severity: 'critical', target: 'http://x/rest/user/login', raw: SQLI_RAW });
    const v = validateClaim(e);
    expect(v.claimsExploitation).toBe(true);
    expect(v.supported).toBe(true);
    expect(v.gaps).toHaveLength(0);
  });

  it('flags an exploitation claim with no steps or proof', () => {
    const e = deriveEvidence({ title: 'Total compromise', severity: 'critical', target: 'x.example.com', raw: 'The system was fully exploited and compromised.' });
    const v = validateClaim(e);
    expect(v.claimsExploitation).toBe(true);
    expect(v.supported).toBe(false);
    expect(v.gaps.join(' ')).toMatch(/proof|steps/i);
  });

  it('renders a NIST finding block containing all mandated pieces', () => {
    const e = deriveEvidence({ title: 'SQLi', severity: 'critical', target: 'http://x/rest/user/login', raw: SQLI_RAW });
    const block = buildFindingBlock(e);
    expect(block).toMatch(/System details/);
    expect(block).toMatch(/Steps taken to exploit/);
    expect(block).toMatch(/Proof-of-concept evidence/);
    expect(block).toMatch(/Risk impact assessment/);
  });

  it('surfaces an explicit evidence-gap note when unsupported', () => {
    const e = deriveEvidence({ title: 'Compromise', severity: 'critical', target: 'x', raw: 'exploited successfully' });
    const block = buildFindingBlock(e);
    expect(block).toMatch(/Evidence gap/i);
  });
});
