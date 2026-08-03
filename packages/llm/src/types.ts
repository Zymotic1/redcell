/**
 * LLM configuration model (governance layer). Pure types — safe in browser + node.
 *
 * The control plane governs *which* provider/model a tenant uses and whether it's
 * public (cloud API) or private (self-hosted / local). The engine (PentAGI) owns
 * the actual multi-provider agent inference. Secrets are never modeled here — only
 * a reference to which credential the secret resolver should supply server-side.
 */
export type LlmProviderId = 'anthropic' | 'openai' | 'ollama' | 'lmstudio';

/** public = cloud API (data leaves the boundary); private = self-hosted/local model. */
export type LlmKind = 'public' | 'private';

export type LlmPurpose = 'chat' | 'embedding';

/**
 * How the router uses a pool of two or more selected models:
 *  - 'failover'  → always the primary; fall back to the next only on error.
 *  - 'balanced'  → distribute independent tasks across the whole pool and return
 *                  each result as it completes (load balancing).
 */
export type RoutingStrategy = 'failover' | 'balanced';

/** Per-provider model choice, picked from that provider's live model list. */
export interface ProviderModelConfig {
  /** The model used first for this provider. */
  primaryModel: string;
  /** Optional fallback model (same provider) tried if the primary errors. */
  backupModel?: string | null;
  /** Optional embedding model (providers that support embeddings). */
  embeddingModel?: string | null;
}

export interface ProviderDef {
  id: LlmProviderId;
  label: string;
  kind: LlmKind;
  /** Env/secret-manager key holding the API key; null for keyless local providers. */
  secretEnv: string | null;
  /** Env key holding a custom base URL (for private/OpenAI-compatible endpoints). */
  baseUrlEnv?: string;
  /** Fallback base URL when neither settings nor env provide one. */
  defaultBaseUrl?: string;
  defaultModel: string;
  defaultEmbedding?: string;
  supportsEmbedding: boolean;
  docsUrl?: string;
}

/** A tenant's (or engagement's) chosen LLM configuration. Non-secret. */
export interface LlmSettings {
  provider: LlmProviderId;
  model: string;
  embeddingModel?: string | null;
  /** Derived from the provider by default; stored so the UI can show it explicitly. */
  mode: LlmKind;
  /** Override base URL for private/self-hosted endpoints. */
  baseUrl?: string | null;
  /**
   * Firm governance allowlist: which providers may be selected as the active one.
   * A provider absent from this list is toggled OFF in the settings UI and MUST NOT
   * be invoked by the router. Undefined = all providers enabled (backwards-compatible).
   */
  enabledProviders?: LlmProviderId[];
  /**
   * Per-provider model selection (primary/backup/embedding), keyed by provider id.
   * Only providers in `enabledProviders` contribute to the router pool. Absent →
   * the provider's registry default model is used.
   */
  providerModels?: Partial<Record<LlmProviderId, ProviderModelConfig>>;
  /** How the router uses a multi-model pool. Default 'failover'. */
  routingStrategy?: RoutingStrategy;
}

export interface ValidationResult {
  ok: boolean;
  provider: LlmProviderId;
  model: string;
  kind: LlmKind;
  latencyMs?: number;
  detail?: string;
  error?: string;
}
