/**
 * Scope egress guard — a PURE scope check (no network, no tools, no port lists).
 *
 * RedCell never runs recon/scan/exploit tools itself; all testing is executed by the
 * PentAGI engine. This module exists only as a defense-in-depth guard that governed
 * execution paths (e.g. the operator session broker) call to refuse any target outside
 * the engagement scope. It deliberately contains no tool execution.
 */
import { evaluateScope, type ScopeEntry } from '@redcell/policy';

export class EgressBlockedError extends Error {
  constructor(
    public target: string,
    public reason: string,
  ) {
    super(`egress blocked: ${target} is out of scope (${reason})`);
    this.name = 'EgressBlockedError';
  }
}

/** Throw if `target` is not within the engagement scope. */
export function assertInScope(target: string, scope: ScopeEntry[]): void {
  const decision = evaluateScope(target, scope);
  if (!decision.allowed) throw new EgressBlockedError(target, decision.reason);
}
