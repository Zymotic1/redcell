/**
 * Router pool construction (pure — safe in browser + node). Turns an LlmSettings
 * choice into the ordered list of concrete route targets the control-plane router
 * will actually invoke, honouring the firm allowlist as the ABSOLUTE gate: a
 * provider that is not enabled never appears in the pool, so it can never be used.
 *
 * The network calls (chat/validate) live in the control plane; this module only
 * decides *which* provider+model may be dispatched and in what order.
 */
import { PROVIDERS } from './registry.ts';
import type { LlmProviderId, LlmKind, LlmSettings, RoutingStrategy } from './types.ts';

/** One concrete, dispatchable target: a specific model on a specific provider. */
export interface RouteTarget {
  provider: LlmProviderId;
  model: string;
  kind: LlmKind;
  /** true for the provider's backup model (tried after its primary). */
  isBackup: boolean;
  baseUrl?: string | null;
}

/** The set of providers the settings actually permit (allowlist ∩ known providers). */
export function enabledProviderIds(settings: LlmSettings): LlmProviderId[] {
  const all = Object.keys(PROVIDERS) as LlmProviderId[];
  const list =
    Array.isArray(settings.enabledProviders) && settings.enabledProviders.length > 0
      ? settings.enabledProviders
      : all;
  return all.filter((id) => list.includes(id));
}

/** Is a provider permitted to be invoked under these settings? (the absolute gate) */
export function isProviderEnabled(settings: LlmSettings, provider: LlmProviderId): boolean {
  return enabledProviderIds(settings).includes(provider);
}

/**
 * Build the ordered route pool.
 *
 * Order: the active provider first (settings.provider) so `failover` prefers the
 * operator's chosen primary, then the remaining enabled providers. Within each
 * provider the primary model precedes its backup. Only enabled providers appear.
 */
export function buildRoutePool(settings: LlmSettings): RouteTarget[] {
  const enabled = enabledProviderIds(settings);
  // Active provider leads, if it is itself enabled; otherwise natural order.
  const ordered = enabled.includes(settings.provider)
    ? [settings.provider, ...enabled.filter((p) => p !== settings.provider)]
    : enabled;

  const pool: RouteTarget[] = [];
  for (const provider of ordered) {
    const def = PROVIDERS[provider];
    const cfg = settings.providerModels?.[provider];
    // The active provider uses the explicitly-chosen model when the panel set one;
    // every other provider uses its configured primary, else its registry default.
    const primary =
      (provider === settings.provider ? settings.model : undefined) ??
      cfg?.primaryModel ??
      def.defaultModel;
    const baseUrl = provider === settings.provider ? settings.baseUrl ?? null : null;
    pool.push({ provider, model: primary, kind: def.kind, isBackup: false, baseUrl });
    if (cfg?.backupModel && cfg.backupModel !== primary) {
      pool.push({ provider, model: cfg.backupModel, kind: def.kind, isBackup: true, baseUrl });
    }
  }
  return pool;
}

export function routingStrategyOf(settings: LlmSettings): RoutingStrategy {
  return settings.routingStrategy === 'balanced' ? 'balanced' : 'failover';
}

/**
 * Deterministic round-robin index for balanced dispatch of the Nth task across a
 * pool of `size` targets. Deterministic (no RNG) so it is testable and resumable.
 */
export function balancedIndex(taskIndex: number, size: number): number {
  if (size <= 0) return 0;
  return ((taskIndex % size) + size) % size;
}
