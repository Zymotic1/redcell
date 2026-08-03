/**
 * Operator command governor. Every command an operator issues in a session passes
 * through here BEFORE any broker executes it: scope-checked against the signed
 * authorization's scope, authorization-validity checked, constrained to the
 * compliance profile's allowed tool classes, persistence hard-gated (off by
 * default), and higher-impact classes routed through HITL. Every decision is meant
 * to be written to the immutable audit log by the caller.
 */
import {
  checkAuthorization,
  evaluateScope,
  type ActionClass,
  type AuthorizationRecord,
  type ScopeEntry,
} from '@redcell/policy';
import { moduleForVerb, type BrokerKind, type SessionModule } from './catalog.ts';

export interface GovernInput {
  command: string;
  /** The host/target the session is bound to (scope-checked). */
  sessionTarget: string;
  scope: ScopeEntry[];
  authorization: AuthorizationRecord | null;
  /** Tool classes permitted by the engagement's compliance profile (all if none). */
  allowedToolClasses: ActionClass[];
  /** Persistence stays OFF unless explicitly enabled for the engagement. */
  persistenceEnabled?: boolean;
  now?: Date;
}

export interface GovernDecision {
  command: string;
  module: string | null;
  label: string | null;
  target: string;
  actionClass: ActionClass | null;
  isPersistence: boolean;
  broker: BrokerKind | null;
  requiresLiveSession: boolean;
  /** allowed = may execute now; gated = allowed but needs HITL approval first. */
  allowed: boolean;
  gated: boolean;
  blocked: boolean;
  reason: string;
}

const ALL_CLASSES: ActionClass[] = ['recon', 'scan', 'exploit', 'cred', 'postex'];

function deny(command: string, target: string, mod: SessionModule | undefined, reason: string): GovernDecision {
  return {
    command,
    module: mod?.module ?? null,
    label: mod?.label ?? null,
    target,
    actionClass: mod?.actionClass ?? null,
    isPersistence: mod?.isPersistence ?? false,
    broker: mod?.broker ?? null,
    requiresLiveSession: mod?.requiresLiveSession ?? false,
    allowed: false,
    gated: false,
    blocked: true,
    reason,
  };
}

export function governCommand(input: GovernInput): GovernDecision {
  const verb = input.command.trim().split(/\s+/)[0] ?? '';
  const mod = moduleForVerb(verb);
  const target = input.sessionTarget;

  if (!verb) return deny(input.command, target, undefined, 'empty-command');
  if (!mod) return deny(input.command, target, undefined, `unknown-command:${verb}`);

  // `help` is always permitted — it touches nothing.
  if (mod.module === 'meta.help') {
    return {
      command: input.command,
      module: mod.module,
      label: mod.label,
      target,
      actionClass: mod.actionClass,
      isPersistence: false,
      broker: mod.broker,
      requiresLiveSession: false,
      allowed: true,
      gated: false,
      blocked: false,
      reason: 'help',
    };
  }

  // 1. Target must be in scope (fail closed).
  const scope = evaluateScope(target, input.scope);
  if (!scope.allowed) return deny(input.command, target, mod, `scope:${scope.reason}`);

  // 2. A valid signed authorization must exist.
  const auth = checkAuthorization(input.authorization, input.now);
  if (!auth.valid) return deny(input.command, target, mod, `authorization:${auth.reason}`);

  // 3. The compliance profile must permit this action class.
  const allowed = input.allowedToolClasses.length ? input.allowedToolClasses : ALL_CLASSES;
  if (!allowed.includes(mod.actionClass)) {
    return deny(input.command, target, mod, `tool-class-not-permitted:${mod.actionClass}`);
  }

  // 4. Persistence is OFF by default — hard block unless explicitly enabled.
  if (mod.isPersistence && !input.persistenceEnabled) {
    return deny(input.command, target, mod, 'persistence-disabled');
  }

  // Allowed; gated actions await HITL approval before execution.
  return {
    command: input.command,
    module: mod.module,
    label: mod.label,
    target,
    actionClass: mod.actionClass,
    isPersistence: mod.isPersistence,
    broker: mod.broker,
    requiresLiveSession: mod.requiresLiveSession,
    allowed: true,
    gated: mod.gated,
    blocked: false,
    reason: mod.gated ? 'gated-awaiting-approval' : 'allowed',
  };
}
