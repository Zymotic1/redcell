/**
 * The dispatch gate — combines authorization + scope into the one decision the
 * whole product hinges on: may this engagement run *this action* against *this
 * target* right now? Also maps action classes to required authorization and HITL.
 */
import { checkAuthorization, type AuthorizationRecord } from './authorization.ts';
import { evaluateScope, hasDefinedScope, type ScopeEntry } from './scope.ts';

export type ActionClass = 'recon' | 'scan' | 'exploit' | 'cred' | 'postex';

export interface ActionPolicy {
  /** Does this action class require a valid signed authorization to run at all? */
  requiresAuthorization: boolean;
  /** Is a human-in-the-loop approval gate required before each action of this class by default? */
  hitlByDefault: boolean;
}

// Higher-impact classes carry a mandatory HITL floor by default (checkpoint policy, M6 tightens this).
export const ACTION_POLICY: Record<ActionClass, ActionPolicy> = {
  recon: { requiresAuthorization: true, hitlByDefault: false },
  scan: { requiresAuthorization: true, hitlByDefault: false },
  exploit: { requiresAuthorization: true, hitlByDefault: true },
  cred: { requiresAuthorization: true, hitlByDefault: true },
  postex: { requiresAuthorization: true, hitlByDefault: true },
};

export interface DispatchInput {
  authorization: AuthorizationRecord | null | undefined;
  scope: ScopeEntry[];
  now?: Date;
}

export interface DispatchDecision {
  allowed: boolean;
  reasons: string[];
}

/** Can this engagement dispatch a Run at all? Needs a valid signed auth AND defined scope. */
export function canDispatchRun(input: DispatchInput): DispatchDecision {
  const reasons: string[] = [];
  const auth = checkAuthorization(input.authorization, input.now);
  if (!auth.valid) reasons.push(`authorization:${auth.reason}`);
  if (!hasDefinedScope(input.scope)) reasons.push('scope:none-defined');
  return { allowed: reasons.length === 0, reasons };
}

export interface ActionInput extends DispatchInput {
  target: string;
  action: ActionClass;
}

export interface ActionDecision {
  allowed: boolean;
  gated: boolean; // requires HITL approval before executing
  reasons: string[];
}

/**
 * Evaluate a concrete action against target within an engagement's constraints.
 * `gated` means allowed-but-blocked-pending-human-approval (HITL), rendered as an
 * inline blocking card in the run workspace — never auto-executed.
 */
export function evaluateAction(input: ActionInput): ActionDecision {
  const reasons: string[] = [];
  const policy = ACTION_POLICY[input.action];

  if (policy.requiresAuthorization) {
    const auth = checkAuthorization(input.authorization, input.now);
    if (!auth.valid) reasons.push(`authorization:${auth.reason}`);
  }

  const scope = evaluateScope(input.target, input.scope);
  if (!scope.allowed) reasons.push(`scope:${scope.reason}`);

  return {
    allowed: reasons.length === 0,
    gated: reasons.length === 0 && policy.hitlByDefault,
    reasons,
  };
}
