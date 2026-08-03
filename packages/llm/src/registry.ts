import type { LlmProviderId, LlmSettings, ProviderDef } from './types.ts';

/**
 * Provider registry. `defaultModel`/`defaultEmbedding` are current, safe defaults;
 * env can override per deployment. Model *selection* is a settings choice — the
 * registry only supplies sane starting points and the secret-key binding.
 *
 * Note: model IDs current as of 2026-07. Anthropic default is claude-opus-4-8
 * (claude-opus-4-0 / -20250514 retired 2026-06-15). Cheap validation uses Haiku.
 */
export const PROVIDERS: Record<LlmProviderId, ProviderDef> = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    kind: 'public',
    secretEnv: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-opus-4-8',
    supportsEmbedding: false,
    docsUrl: 'https://docs.anthropic.com',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    kind: 'public',
    secretEnv: 'OPENAI_API_KEY',
    baseUrlEnv: 'OPENAI_BASE_URL',
    defaultBaseUrl: 'https://api.openai.com',
    defaultModel: 'gpt-5.2',
    defaultEmbedding: 'text-embedding-3-large',
    supportsEmbedding: true,
    docsUrl: 'https://platform.openai.com/docs',
  },
  ollama: {
    id: 'ollama',
    label: 'Private / Local (Ollama, OpenAI-compatible)',
    kind: 'private',
    secretEnv: null, // local endpoint, typically no key
    baseUrlEnv: 'OLLAMA_BASE_URL',
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'llama3.1',
    defaultEmbedding: 'nomic-embed-text',
    supportsEmbedding: true,
    docsUrl: 'https://ollama.com',
  },
  lmstudio: {
    id: 'lmstudio',
    label: 'Private / Local (LM Studio, OpenAI-compatible)',
    kind: 'private',
    secretEnv: null, // local endpoint, keyless (LM Studio ignores the token)
    baseUrlEnv: 'LMSTUDIO_BASE_URL',
    defaultBaseUrl: 'http://192.168.64.1:1234',
    // Best tool-use-capable model on the local endpoint (27B, 262k ctx).
    defaultModel: 'qwen/qwen3.6-27b',
    defaultEmbedding: 'text-embedding-nomic-embed-text-v1.5',
    supportsEmbedding: true,
    docsUrl: 'https://lmstudio.ai/docs/api/openai-api',
  },
};

export const PROVIDER_LIST: ProviderDef[] = Object.values(PROVIDERS);

/** All provider ids — the default enabled set (every provider toggled on). */
export const ALL_PROVIDER_IDS: LlmProviderId[] = PROVIDER_LIST.map((p) => p.id);

/** A default settings object for a provider (used when a tenant first configures). */
export function defaultSettingsFor(id: LlmProviderId): LlmSettings {
  const p = PROVIDERS[id];
  return {
    provider: id,
    model: p.defaultModel,
    embeddingModel: p.defaultEmbedding ?? null,
    mode: p.kind,
    baseUrl: p.defaultBaseUrl ?? null,
    enabledProviders: [...ALL_PROVIDER_IDS],
  };
}

/** A cheap model per provider for connection validation (keeps test cost minimal). */
export function validationModel(id: LlmProviderId, configured: string): string {
  if (id === 'anthropic') return 'claude-haiku-4-5';
  return configured;
}
