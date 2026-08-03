/**
 * The Conductor — assigns exactly ONE engine per task so engines complement instead of
 * competing, and returns capability-scored recommendations that the agents (LLM planner)
 * may override. See docs/ORCHESTRATION.md.
 */
import {
  ENGINES,
  engineById,
  type Domain,
  type EngineCapability,
  type EngineId,
  type Phase,
} from './registry.ts';

export interface Task {
  /** Short id/label for the task (e.g. "exploit:web-app"). */
  key: string;
  domain: Domain;
  phase: Phase;
  /** Optional in-scope target the task concerns. */
  target?: string;
}

export interface RoutingContext {
  /** Engines the firm has enabled (defaults to all adapter-ready engines). */
  enabled?: EngineId[];
  /** Tool classes the compliance profile permits (recon/scan/exploit/cred/postex…). */
  allowedPhases?: Phase[];
  /** Firm routing preference: nudge a domain toward a specific engine. */
  preference?: Partial<Record<Domain, EngineId>>;
  /** Only route to engines that have a working adapter (default true at dispatch time). */
  requireAdapterReady?: boolean;
  /**
   * Autonomy level. 'supervised' → take the deterministic top pick (no agent override);
   * 'semi'/'autonomous' → the recommendation is advisory and the planner may override.
   */
  autonomy?: 'supervised' | 'semi' | 'autonomous';
}

export interface EngineScore {
  engine: EngineCapability;
  score: number;
  reasons: string[];
}

export interface Recommendation {
  task: Task;
  /** Ranked candidates, best first. Empty if nothing is capable+allowed. */
  ranked: EngineScore[];
  /** The Conductor's pick (top of `ranked`) — one owner, no competition. */
  owner: EngineCapability | null;
  /** Whether the agents may override this pick (false under 'supervised'). */
  overridable: boolean;
  /** 0..1 — how clearly the owner beat the runner-up. Low = ask the planner. */
  confidence: number;
  rationale: string;
}

const GENERALIST: EngineId = 'pentagi';
// A specialist must beat the generalist's domain strength by this margin to take a task.
const SPECIALIST_MARGIN = 0.1;

function isEnabled(e: EngineCapability, ctx: RoutingContext): boolean {
  if (ctx.requireAdapterReady !== false && !e.adapterReady) return false;
  if (ctx.enabled && !ctx.enabled.includes(e.id)) return false;
  return true;
}

/** Score every capable+allowed engine for a task; higher is better. */
export function selectEngine(task: Task, ctx: RoutingContext = {}): Recommendation {
  const allowed = ctx.allowedPhases;
  const candidates = ENGINES.filter(
    (e) =>
      isEnabled(e, ctx) &&
      e.domains.includes(task.domain) &&
      e.phases.includes(task.phase) &&
      (!allowed || allowed.includes(task.phase)),
  );

  const scored: EngineScore[] = candidates.map((e) => {
    const reasons: string[] = [];
    let score = e.strength[task.domain] ?? 0.4;
    reasons.push(`${task.domain} strength ${score.toFixed(2)}`);

    // Firm preference nudges a domain toward a specific engine.
    if (ctx.preference?.[task.domain] === e.id) {
      score += 0.15;
      reasons.push('firm preference');
    }
    // C2/post-ex owners are correct precisely for post-ex; penalise them elsewhere so a
    // C2 framework never wins a recon/scan task.
    if (e.kind === 'c2' && task.phase !== 'post-ex' && task.phase !== 'exploit') {
      score -= 0.5;
      reasons.push('C2 engine off-phase');
    }
    // Copyleft isolation is a plus for compliance clarity, never a competitive edge.
    if (e.isolated) reasons.push(`${e.license} · isolated out-of-process`);
    return { engine: e, score, reasons };
  });

  scored.sort((a, b) => b.score - a.score);

  // Complement-not-compete: keep the generalist as owner unless a specialist clears the
  // margin. This stops a 0.71-vs-0.70 coin-flip from yanking work off the prime contractor.
  let owner = scored[0]?.engine ?? null;
  const generalist = scored.find((s) => s.engine.id === GENERALIST);
  if (owner && generalist && owner.id !== GENERALIST) {
    const top = scored[0]!;
    if (top.score - generalist.score < SPECIALIST_MARGIN) {
      owner = generalist.engine;
    }
  }

  const runnerUp = scored.find((s) => s.engine.id !== owner?.id);
  const ownerScore = scored.find((s) => s.engine.id === owner?.id)?.score ?? 0;
  const confidence = owner ? Math.min(1, Math.max(0.2, ownerScore - (runnerUp?.score ?? 0) + 0.5)) : 0;
  const overridable = ctx.autonomy !== 'supervised';

  const rationale = owner
    ? `${owner.id === GENERALIST ? 'Generalist' : 'Specialist'} owns ${task.phase} on the ${task.domain} surface` +
      (runnerUp ? `; ${runnerUp.engine.id} available as complement/fallback.` : '.') +
      (overridable ? ' Agents may override with scenario-specific reasoning.' : ' Supervised mode: fixed pick.')
    : `No enabled engine covers ${task.phase} on ${task.domain}.`;

  return { task, ranked: scored, owner, overridable, confidence, rationale };
}

/**
 * Decompose an engagement into a phase pipeline of tasks and assign a single owner to
 * each. Handoffs are sequenced (recon → specialist exploit/validate → post-ex → report)
 * so no two engines touch the same surface at once. This is the plan the mission carries
 * into the engine — advisory capability guidance the agents refine at runtime.
 */
export interface EngagementPlan {
  domain: Domain;
  steps: Recommendation[];
  /** Human, tool-free summary of the intended path (safe to log). */
  narrative: string;
}

export function planEngagement(domain: Domain, ctx: RoutingContext = {}): EngagementPlan {
  const phases: Phase[] = ['recon', 'scan', 'exploit', 'validate', 'post-ex', 'report'];
  const steps = phases
    .filter((p) => !ctx.allowedPhases || ctx.allowedPhases.includes(p) || p === 'recon' || p === 'report')
    .map((phase) => selectEngine({ key: `${phase}:${domain}`, domain, phase }, ctx))
    .filter((r) => r.owner != null);

  // Tool-free narrative: describe the path by capability + who owns each seam, but never
  // leak an engine name into anything operator-facing (this string is safe by construction
  // because it names phases, not tools).
  const owners = new Set(steps.map((s) => s.owner!.id));
  const narrative =
    owners.size > 1
      ? 'A generalist assessment drives recon and cross-surface synthesis; specialist capability is engaged for the surfaces where it proves and validates faster, and post-exploitation runs only after a finding is confirmed.'
      : 'A single assessment engine drives the full recon → validation → reporting path for this engagement.';

  return { domain, steps, narrative };
}

/** Convenience: which engine owns a given phase in a plan (for the mission annotation). */
export function ownerForPhase(plan: EngagementPlan, phase: Phase): EngineCapability | null {
  return plan.steps.find((s) => s.task.phase === phase)?.owner ?? null;
}

export { ENGINES, engineById };
