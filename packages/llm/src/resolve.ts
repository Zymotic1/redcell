import type { LlmSettings } from './types.ts';

/**
 * Effective-config resolution: firm default, optionally overridden per engagement
 * (the InheritableSetting altitude pattern). Any field the engagement sets wins;
 * unset fields inherit the firm default.
 */
export function resolveEffectiveLlm(
  firmDefault: LlmSettings,
  engagementOverride?: Partial<LlmSettings> | null,
): LlmSettings {
  if (!engagementOverride) return firmDefault;
  return {
    provider: engagementOverride.provider ?? firmDefault.provider,
    model: engagementOverride.model ?? firmDefault.model,
    embeddingModel: engagementOverride.embeddingModel ?? firmDefault.embeddingModel,
    mode: engagementOverride.mode ?? firmDefault.mode,
    baseUrl: engagementOverride.baseUrl ?? firmDefault.baseUrl,
    // The enabled-provider allowlist + per-provider model pool + routing strategy are
    // firm-level governance controls; an engagement override never widens or narrows them.
    enabledProviders: firmDefault.enabledProviders,
    providerModels: firmDefault.providerModels,
    routingStrategy: firmDefault.routingStrategy,
  };
}
