/**
 * Live model discovery — asks each provider's API which models the tenant's key can
 * actually use, so the settings UI offers a real list (primary/backup pickers) rather
 * than a free-text box. No mocks: an empty list means the endpoint returned nothing or
 * the key is unset. Keys come from the org key store server-side; never the browser.
 */
import { PROVIDERS, type LlmProviderId, type SecretResolver } from '@redcell/llm';

export interface ModelInfo {
  id: string;
  /** 'chat' (completion) or 'embedding' — heuristic from the id, for UI grouping. */
  kind: 'chat' | 'embedding';
  label?: string;
}

export interface ModelListResult {
  provider: LlmProviderId;
  ok: boolean;
  models: ModelInfo[];
  error?: string;
}

function classify(id: string): 'chat' | 'embedding' {
  return /embed|embedding/i.test(id) ? 'embedding' : 'chat';
}

function baseUrlFor(provider: LlmProviderId, resolver: SecretResolver): string | undefined {
  const def = PROVIDERS[provider];
  if (def.baseUrlEnv && resolver.get(def.baseUrlEnv)) return resolver.get(def.baseUrlEnv);
  return def.defaultBaseUrl;
}

/** List the models available to this org for a provider (live). */
export async function listModels(
  provider: LlmProviderId,
  resolver: SecretResolver,
): Promise<ModelListResult> {
  const def = PROVIDERS[provider];
  const key = def.secretEnv ? resolver.get(def.secretEnv) : undefined;
  try {
    // Anthropic uses x-api-key + a version header (not the OpenAI Bearer surface).
    if (provider === 'anthropic') {
      if (!key) return { provider, ok: false, models: [], error: `Missing ${def.secretEnv}` };
      const resp = await fetch('https://api.anthropic.com/v1/models?limit=1000', {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) return { provider, ok: false, models: [], error: `HTTP ${resp.status}` };
      const body = (await resp.json()) as { data?: Array<{ id: string; display_name?: string }> };
      const models = (body.data ?? []).map((m) => ({
        id: m.id,
        kind: classify(m.id),
        label: m.display_name,
      }));
      return { provider, ok: true, models };
    }

    // OpenAI-compatible surface (OpenAI cloud, Ollama, LM Studio): GET /v1/models.
    const base = baseUrlFor(provider, resolver);
    if (!base) return { provider, ok: false, models: [], error: 'No base URL configured' };
    if (def.secretEnv && !key) return { provider, ok: false, models: [], error: `Missing ${def.secretEnv}` };
    const url = `${base.replace(/\/+$/, '')}/v1/models`;
    const resp = await fetch(url, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) return { provider, ok: false, models: [], error: `HTTP ${resp.status} from ${url}` };
    const body = (await resp.json()) as { data?: Array<{ id: string }> };
    const models = (body.data ?? [])
      .map((m) => ({ id: m.id, kind: classify(m.id) }))
      .sort((a, b) => a.id.localeCompare(b.id));
    return { provider, ok: true, models };
  } catch (e) {
    return { provider, ok: false, models: [], error: (e as Error).message };
  }
}
