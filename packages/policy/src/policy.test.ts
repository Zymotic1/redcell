/**
 * Unit tests for the Authorization/Scope policy engine — pure logic, no DB.
 * Uses the real lab range (10.88.12.226) as the in-scope example.
 */
import { describe, expect, it } from 'vitest';
import { evaluateScope, ipInCidr, parseTarget, hasDefinedScope } from './scope.ts';
import { checkAuthorization } from './authorization.ts';
import { canDispatchRun, evaluateAction } from './dispatch.ts';
import type { ScopeEntry } from './scope.ts';
import type { AuthorizationRecord } from './authorization.ts';

const LAB_SCOPE: ScopeEntry[] = [{ kind: 'cidr', value: '10.88.12.226/32', in_scope: true }];

const validAuth: AuthorizationRecord = {
  status: 'authorized',
  approver_name: 'Jane Approver',
  signature: 'sig-abc123',
  valid_from: '2026-01-01T00:00:00Z',
  valid_to: '2026-12-31T23:59:59Z',
};
const NOW = new Date('2026-07-21T12:00:00Z');

describe('ipInCidr', () => {
  it('matches inside /24', () => {
    expect(ipInCidr('10.88.12.226', '10.88.12.0/24')).toBe(true);
  });
  it('rejects outside /24', () => {
    expect(ipInCidr('10.88.13.5', '10.88.12.0/24')).toBe(false);
  });
  it('handles /32 exact', () => {
    expect(ipInCidr('10.88.12.226', '10.88.12.226/32')).toBe(true);
    expect(ipInCidr('10.88.12.227', '10.88.12.226/32')).toBe(false);
  });
  it('rejects malformed', () => {
    expect(ipInCidr('10.88.12.226', 'garbage')).toBe(false);
    expect(ipInCidr('999.1.1.1', '10.0.0.0/8')).toBe(false);
  });
});

describe('parseTarget', () => {
  it('parses url with port', () => {
    const t = parseTarget('http://10.88.12.226:3000/#/login');
    expect(t?.host).toBe('10.88.12.226');
    expect(t?.ip).toBe('10.88.12.226');
    expect(t?.port).toBe(3000);
  });
  it('parses host:port', () => {
    const t = parseTarget('10.88.12.226:445');
    expect(t?.ip).toBe('10.88.12.226');
    expect(t?.port).toBe(445);
  });
  it('fails closed on empty', () => {
    expect(parseTarget('   ')).toBeNull();
  });
});

describe('evaluateScope', () => {
  it('allows an in-scope lab IP (Juice Shop)', () => {
    expect(evaluateScope('http://10.88.12.226:3000', LAB_SCOPE).allowed).toBe(true);
  });
  it('allows the SMB/MySQL ports on the same host', () => {
    expect(evaluateScope('10.88.12.226:445', LAB_SCOPE).allowed).toBe(true);
    expect(evaluateScope('10.88.12.226:3306', LAB_SCOPE).allowed).toBe(true);
  });
  it('denies an out-of-range host (fail closed / not-in-scope)', () => {
    const d = evaluateScope('10.88.12.31', LAB_SCOPE); // the DB host — must NOT be testable
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('not-in-scope');
  });
  it('explicit out-of-scope beats a broader allow', () => {
    const scope: ScopeEntry[] = [
      { kind: 'cidr', value: '10.88.12.0/24', in_scope: true },
      { kind: 'host', value: '10.88.12.31', in_scope: false }, // carve out the DB host
    ];
    expect(evaluateScope('10.88.12.226', scope).allowed).toBe(true);
    const denied = evaluateScope('10.88.12.31', scope);
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('explicitly-out-of-scope');
  });
  it('domain matching covers subdomains', () => {
    const scope: ScopeEntry[] = [{ kind: 'domain', value: 'example.com', in_scope: true }];
    expect(evaluateScope('https://app.example.com', scope).allowed).toBe(true);
    expect(evaluateScope('https://evil.com', scope).allowed).toBe(false);
  });
});

describe('checkAuthorization', () => {
  it('accepts a valid signed authorization in-window', () => {
    expect(checkAuthorization(validAuth, NOW).valid).toBe(true);
  });
  it('rejects null', () => {
    expect(checkAuthorization(null, NOW).reason).toBe('no-authorization');
  });
  it('rejects unsigned', () => {
    expect(checkAuthorization({ ...validAuth, signature: '' }, NOW).reason).toBe('unsigned');
  });
  it('rejects when status not authorized', () => {
    expect(checkAuthorization({ ...validAuth, status: 'awaiting' }, NOW).valid).toBe(false);
  });
  it('rejects expired by window', () => {
    const past = new Date('2027-01-02T00:00:00Z');
    expect(checkAuthorization(validAuth, past).reason).toBe('expired');
  });
  it('rejects not-yet-valid', () => {
    const early = new Date('2025-01-01T00:00:00Z');
    expect(checkAuthorization(validAuth, early).reason).toBe('not-yet-valid');
  });
});

describe('canDispatchRun', () => {
  it('allows with valid auth + defined scope', () => {
    expect(canDispatchRun({ authorization: validAuth, scope: LAB_SCOPE, now: NOW }).allowed).toBe(
      true,
    );
  });
  it('blocks with no scope', () => {
    const d = canDispatchRun({ authorization: validAuth, scope: [], now: NOW });
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain('scope:none-defined');
  });
  it('blocks with no authorization', () => {
    const d = canDispatchRun({ authorization: null, scope: LAB_SCOPE, now: NOW });
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain('authorization:no-authorization');
  });
});

describe('evaluateAction', () => {
  it('recon against in-scope target is allowed, not gated', () => {
    const d = evaluateAction({
      authorization: validAuth,
      scope: LAB_SCOPE,
      target: 'http://10.88.12.226:3000',
      action: 'recon',
      now: NOW,
    });
    expect(d.allowed).toBe(true);
    expect(d.gated).toBe(false);
  });
  it('exploit against in-scope target is allowed BUT gated (HITL)', () => {
    const d = evaluateAction({
      authorization: validAuth,
      scope: LAB_SCOPE,
      target: '10.88.12.226:445',
      action: 'exploit',
      now: NOW,
    });
    expect(d.allowed).toBe(true);
    expect(d.gated).toBe(true);
  });
  it('any action against out-of-scope host is blocked', () => {
    const d = evaluateAction({
      authorization: validAuth,
      scope: LAB_SCOPE,
      target: '10.88.12.31',
      action: 'recon',
      now: NOW,
    });
    expect(d.allowed).toBe(false);
    expect(d.reasons.some((r) => r.startsWith('scope:'))).toBe(true);
  });
  it('unsigned authorization blocks even in-scope recon', () => {
    const d = evaluateAction({
      authorization: { ...validAuth, signature: null },
      scope: LAB_SCOPE,
      target: '10.88.12.226',
      action: 'recon',
      now: NOW,
    });
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain('authorization:unsigned');
  });
});

describe('hasDefinedScope', () => {
  it('true only with an in-scope entry', () => {
    expect(hasDefinedScope(LAB_SCOPE)).toBe(true);
    expect(hasDefinedScope([{ kind: 'host', value: 'x', in_scope: false }])).toBe(false);
  });
});

// ── Egress cage (C3) ─────────────────────────────────────────────────────────
import { buildEgressAllowlist, renderNftables } from './egress.ts';

describe('egress allowlist (C3)', () => {
  const scope = [
    { kind: 'cidr' as const, value: '10.88.12.224/29', in_scope: true },
    { kind: 'host' as const, value: '10.88.12.226', in_scope: true },
    { kind: 'url' as const, value: 'http://10.88.12.226:3000', in_scope: true },
    { kind: 'domain' as const, value: 'app.example.com', in_scope: true },
    { kind: 'host' as const, value: '10.88.12.31', in_scope: false },
  ];

  it('turns in-scope entries into CIDRs and surfaces domains separately', () => {
    const a = buildEgressAllowlist(scope);
    expect(a.cidrs).toContain('10.88.12.224/29');
    expect(a.cidrs).toContain('10.88.12.226/32');
    expect(a.domains).toContain('app.example.com');
    expect(a.exclusions).toContain('10.88.12.31');
  });

  it('renders a default-drop nftables ruleset with the in-scope allows + exclusions', () => {
    const rules = renderNftables(buildEgressAllowlist(scope), { dnsResolver: '10.88.12.1' });
    expect(rules).toMatch(/policy drop/);
    expect(rules).toMatch(/10\.88\.12\.224\/29 accept/);
    expect(rules).toMatch(/10\.88\.12\.31\/32 drop/); // explicit out-of-scope exclusion
    expect(rules).toMatch(/udp dport 53 accept/);
  });

  it('the DB host is never in the allowlist', () => {
    const a = buildEgressAllowlist(scope);
    expect(a.cidrs.join(' ')).not.toContain('10.88.12.31');
  });
});
