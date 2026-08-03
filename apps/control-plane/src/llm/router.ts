/**
 * LLM router — one entrypoint the control plane uses for its own governed LLM
 * tasks (report drafting, compliance-profile compilation, summarization), routing
 * to the tenant's chosen provider (public cloud or private/local). This is NOT the
 * agent inference path — PentAGI owns that; this serves the business layer.
 */
import Anthropic from '@anthropic-ai/sdk';
import {
  PROVIDERS,
  buildRoutePool,
  isProviderEnabled,
  routingStrategyOf,
  balancedIndex,
  type LlmProviderId,
  type LlmSettings,
  type RouteTarget,
  type SecretResolver,
} from '@redcell/llm';

export interface ChatInput {
  system?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
}

export interface ChatResult {
  text: string;
  provider: string;
  model: string;
}

function baseUrl(settings: LlmSettings, resolver: SecretResolver): string {
  const def = PROVIDERS[settings.provider];
  return (
    settings.baseUrl ??
    (def.baseUrlEnv ? resolver.get(def.baseUrlEnv) : undefined) ??
    def.defaultBaseUrl ??
    ''
  );
}

/**
 * Single-target chat against a specific provider+model. The provider MUST be enabled
 * in the tenant allowlist — a disabled provider is never invoked (the absolute toggle
 * gate). Callers that want failover/load balancing use routeChat/routeBatch below.
 */
export async function chat(
  settings: LlmSettings,
  input: ChatInput,
  resolver: SecretResolver,
): Promise<ChatResult> {
  if (!isProviderEnabled(settings, settings.provider)) {
    throw new Error(`provider ${settings.provider} is disabled for this tenant`);
  }
  return chatTarget(
    {
      provider: settings.provider,
      model: settings.model,
      kind: PROVIDERS[settings.provider].kind,
      isBackup: false,
      baseUrl: settings.baseUrl ?? baseUrl(settings, resolver),
    },
    input,
    resolver,
  );
}

/** Dispatch one chat request against a specific route target (provider+model+URL). */
export async function chatTarget(
  target: RouteTarget,
  input: ChatInput,
  resolver: SecretResolver,
): Promise<ChatResult> {
  const def = PROVIDERS[target.provider];
  const maxTokens = input.maxTokens ?? 1024;

  if (target.provider === 'anthropic') {
    const key = resolver.get(def.secretEnv!);
    if (!key) throw new Error(`Missing ${def.secretEnv}`);
    const client = new Anthropic({ apiKey: key });
    const msg = await client.messages.create({
      model: target.model,
      max_tokens: maxTokens,
      system: input.system,
      messages: input.messages,
    });
    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return { text, provider: 'anthropic', model: msg.model };
  }

  // OpenAI-compatible (OpenAI cloud or private/local Ollama/LM Studio shim)
  const base = target.baseUrl ?? (def.baseUrlEnv ? resolver.get(def.baseUrlEnv) : undefined) ?? def.defaultBaseUrl ?? '';
  const url = `${base.replace(/\/+$/, '')}/v1/chat/completions`;
  const key = def.secretEnv ? resolver.get(def.secretEnv) : undefined;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({
      model: target.model,
      // OpenAI cloud's current models (gpt-5.x, o-series) REJECT `max_tokens` and require
      // `max_completion_tokens`; local OpenAI-compatible shims (Ollama/LM Studio) only know
      // `max_tokens`. Send the right key per provider so extraction/routing never 400s.
      ...(target.provider === 'openai'
        ? { max_completion_tokens: maxTokens }
        : { max_tokens: maxTokens }),
      messages: [
        ...(input.system ? [{ role: 'system', content: input.system }] : []),
        ...input.messages,
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
  const body = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
  };
  return {
    text: body.choices?.[0]?.message?.content ?? '',
    provider: target.provider,
    model: body.model ?? target.model,
  };
}

/**
 * Failover chat: try the tenant's route pool in order (active provider's primary →
 * its backup → the next enabled provider…), returning the first success. Only enabled
 * providers are in the pool, so a disabled provider is physically never called.
 */
export async function routeChat(
  settings: LlmSettings,
  input: ChatInput,
  resolver: SecretResolver,
): Promise<ChatResult & { attempts: number }> {
  const pool = buildRoutePool(settings);
  if (pool.length === 0) throw new Error('no enabled providers in the router pool');
  let lastErr: Error | null = null;
  let attempts = 0;
  for (const target of pool) {
    attempts++;
    try {
      const res = await chatTarget(target, input, resolver);
      return { ...res, attempts };
    } catch (e) {
      lastErr = e as Error;
    }
  }
  throw new Error(`all ${attempts} route targets failed; last: ${lastErr?.message}`);
}

export interface BatchResult<T> {
  index: number;
  item: T;
  result?: ChatResult;
  error?: string;
  target: { provider: LlmProviderId; model: string };
}

/**
 * Load-balanced batch: distribute N independent chat tasks across the enabled model
 * pool and yield each result AS IT COMPLETES (not in submission order). This is the
 * "distribute tasks and return results as they complete" path.
 *
 *  - strategy 'balanced' → task i is assigned to pool[i % poolSize] (round-robin);
 *    on that target's error it falls back through the rest of the pool.
 *  - strategy 'failover' → every task uses the pool in priority order (routeChat).
 *
 * `concurrency` caps simultaneous in-flight requests (defaults to the pool size, so a
 * 3-model pool runs 3 tasks at once). Yields are ordered by completion time.
 */
export async function* routeBatch<T>(
  settings: LlmSettings,
  items: T[],
  build: (item: T) => ChatInput,
  resolver: SecretResolver,
  opts: { concurrency?: number } = {},
): AsyncGenerator<BatchResult<T>> {
  const pool = buildRoutePool(settings);
  if (pool.length === 0) throw new Error('no enabled providers in the router pool');
  const strategy = routingStrategyOf(settings);
  const concurrency = Math.max(1, opts.concurrency ?? pool.length);

  // Ordered targets for task i: for 'balanced' start at the round-robin slot, then
  // wrap through the rest of the pool as fallbacks; for 'failover' always pool order.
  const targetsFor = (i: number): RouteTarget[] => {
    if (strategy === 'failover') return pool;
    const start = balancedIndex(i, pool.length);
    return [...pool.slice(start), ...pool.slice(0, start)];
  };

  const run = async (index: number): Promise<BatchResult<T>> => {
    const item = items[index] as T;
    const targets = targetsFor(index);
    let lastErr: Error | null = null;
    for (const target of targets) {
      try {
        const result = await chatTarget(target, build(item), resolver);
        return { index, item, result, target: { provider: target.provider, model: target.model } };
      } catch (e) {
        lastErr = e as Error;
      }
    }
    const t = targets[0]!;
    return {
      index,
      item,
      error: lastErr?.message ?? 'all targets failed',
      target: { provider: t.provider, model: t.model },
    };
  };

  // Bounded worker pool that surfaces results the moment each finishes. Each promise
  // resolves to a result carrying its own index; we remove it from the pending map by
  // that index after the race, so simultaneous completions are never dropped.
  let next = 0;
  const pending = new Map<number, Promise<BatchResult<T>>>();
  const launch = (): void => {
    while (pending.size < concurrency && next < items.length) {
      const i = next++;
      pending.set(i, run(i));
    }
  };
  launch();
  while (pending.size > 0) {
    const done = await Promise.race(pending.values());
    pending.delete(done.index);
    yield done;
    launch();
  }
}
