/**
 * SECURITY TEST: the scope egress guard rejects out-of-scope targets fail-closed.
 * RedCell runs no recon/scan tools itself (PentAGI does all testing); this pure guard
 * is the software layer of "egress = scope" that governed paths (e.g. the operator
 * session broker) call. No network is used — it must reject before any socket opens.
 */
import { describe, expect, it } from 'vitest';
import type { ScopeEntry } from '@redcell/policy';
import { EgressBlockedError, assertInScope } from '../src/runs/egress-guard.ts';

const SCOPE: ScopeEntry[] = [
  { kind: 'cidr', value: '10.88.12.226/32', in_scope: true },
  { kind: 'host', value: '10.88.12.31', in_scope: false }, // DB host — explicit deny
];

describe('egress guard (out-of-scope blocked)', () => {
  it('assertInScope allows an in-scope host', () => {
    expect(() => assertInScope('10.88.12.226', SCOPE)).not.toThrow();
  });

  it('assertInScope rejects the out-of-scope DB host', () => {
    expect(() => assertInScope('10.88.12.31', SCOPE)).toThrow(EgressBlockedError);
  });

  it('assertInScope rejects a host not in any scope entry (fail closed)', () => {
    expect(() => assertInScope('8.8.8.8', SCOPE)).toThrow(/out of scope/i);
  });

  it('empty scope blocks everything (nothing is implicitly in scope)', () => {
    expect(() => assertInScope('10.88.12.226', [])).toThrow(EgressBlockedError);
  });
});
