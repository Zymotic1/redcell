/**
 * Live provider connection validation — makes a real, minimal API call per provider
 * so the settings page "Test connection" reflects reality (no mocks). Secrets come
 * from the resolver server-side; they never reach the browser.
 */
import Anthropic from '@anthropic-ai/sdk';
import { PROVIDERS, validationModel, type LlmSettings, type SecretResolver, type ValidationResult } from '@redcell/llm';

function resolveBaseUrl(settings: LlmSettings, resolver: SecretResolver): string | undefined {
  const def = PROVIDERS[settings.provider];
  if (settings.baseUrl) return settings.baseUrl;
  if (def.baseUrlEnv && resolver.get(def.baseUrlEnv)) return resolver.get(def.baseUrlEnv);
  return def.defaultBaseUrl;
}

/** Validate that the configured provider+model+key actually work. Returns a structured result. */
export async function validateProvider(
  settings: LlmSettings,
  resolver: SecretResolver,
): Promise<ValidationResult> {
  const def = PROVIDERS[settings.provider];
  const started = Date.now();
  const base = { provider: settings.provider, model: settings.model, kind: def.kind } as const;

  try {
    if (settings.provider === 'anthropic') {
      const key = def.secretEnv ? resolver.get(def.secretEnv) : undefined;
      if (!key) return { ...base, ok: false, error: `Missing ${def.secretEnv}` };
      const client = new Anthropic({ apiKey: key });
      const model = validationModel('anthropic', settings.model);
      const msg = await client.messages.create({
        model,
        max_tokens: 8,
        messages: [{ role: 'user', content: 'ping' }],
      });
      return {
        ...base,
        ok: true,
        latencyMs: Date.now() - started,
        detail: `ok via ${msg.model}`,
      };
    }

    // openai + ollama share the OpenAI-compatible surface for validation.
    const baseUrl = resolveBaseUrl(settings, resolver);
    if (!baseUrl) return { ...base, ok: false, error: 'No base URL configured' };
    const key = def.secretEnv ? resolver.get(def.secretEnv) : undefined;
    if (def.secretEnv && !key) return { ...base, ok: false, error: `Missing ${def.secretEnv}` };

    // GET /v1/models is a cheap auth-proving call for OpenAI-compatible endpoints.
    // Ollama also serves /v1/models under its OpenAI-compatible shim.
    const url = `${baseUrl.replace(/\/+$/, '')}/v1/models`;
    const resp = await fetch(url, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      return { ...base, ok: false, error: `HTTP ${resp.status} from ${url}` };
    }
    const body = (await resp.json()) as { data?: Array<{ id: string }> };
    const models = (body.data ?? []).map((m) => m.id);
    const hasModel = models.length === 0 ? undefined : models.includes(settings.model);
    return {
      ...base,
      ok: true,
      latencyMs: Date.now() - started,
      detail:
        hasModel === false
          ? `key valid; note: model "${settings.model}" not in ${models.length} listed`
          : `ok (${models.length} models available)`,
    };
  } catch (e) {
    return { ...base, ok: false, latencyMs: Date.now() - started, error: (e as Error).message };
  }
}
