/**
 * Engine key sync — propagate the tenant's LLM governance choices to the forked
 * PentAGI engine.
 *
 * The control-plane router (report drafting, triage, evidence) resolves keys straight
 * from Supabase. The PentAGI engine is a separate Go service that reads its providers
 * from ITS OWN container env at startup; it has no per-flow key parameter. So whenever
 * a toggle or key changes we (1) rewrite the engine's `.env` with the decrypted keys
 * for ENABLED providers, (2) CLEAR the vars of disabled providers so the engine cannot
 * use them, and (3) recreate the `pentagi` container so it re-reads the file.
 *
 * This is gated: it only runs when ENGINE_SYNC_ENABLED=true (it writes a file on the
 * host and shells out to `docker compose`). Everything is best-effort — a sync failure
 * is reported to the caller but never rolls back the Supabase change.
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { PROVIDERS, type LlmProviderId, type LlmSettings } from '@redcell/llm';
import { serviceClient } from '../supabase.ts';
import { loadOrgSecrets, providerKeyStatuses } from '../secrets/keystore.ts';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));

/** The engine's compose directory (apps/engine) and its env file. Overridable. */
function engineDir(): string {
  return process.env.ENGINE_COMPOSE_DIR || resolve(__dirname, '../../../engine');
}
function engineEnvPath(): string {
  return process.env.ENGINE_ENV_PATH || resolve(engineDir(), '.env');
}

export function engineSyncEnabled(): boolean {
  return process.env.ENGINE_SYNC_ENABLED === 'true';
}

/**
 * Map one control-plane provider → the engine env vars it drives. `keyVar` holds the
 * API key; `urlVar` the server URL; `modelVar` (local providers) the model name.
 * These names come from apps/engine/.env.example.
 */
const ENGINE_ENV_MAP: Record<
  LlmProviderId,
  { keyVar?: string; urlVar?: string; modelVar?: string; providerVar?: string; defaultUrl?: string }
> = {
  anthropic: { keyVar: 'ANTHROPIC_API_KEY', urlVar: 'ANTHROPIC_SERVER_URL', defaultUrl: 'https://api.anthropic.com/v1' },
  openai: { keyVar: 'OPEN_AI_KEY', urlVar: 'OPEN_AI_SERVER_URL', defaultUrl: 'https://api.openai.com/v1' },
  ollama: { keyVar: 'OLLAMA_SERVER_API_KEY', urlVar: 'OLLAMA_SERVER_URL', modelVar: 'OLLAMA_SERVER_MODEL' },
  // LM Studio rides the engine's "custom LLM" provider slot (OpenAI-compatible).
  lmstudio: {
    keyVar: 'LLM_SERVER_KEY',
    urlVar: 'LLM_SERVER_URL',
    modelVar: 'LLM_SERVER_MODEL',
    providerVar: 'LLM_SERVER_PROVIDER',
  },
};

/** All engine vars this module manages — cleared unless an enabled provider sets them. */
function managedVars(): string[] {
  const out: string[] = [];
  for (const m of Object.values(ENGINE_ENV_MAP)) {
    for (const v of [m.keyVar, m.urlVar, m.modelVar, m.providerVar]) if (v) out.push(v);
  }
  return out;
}

/** Upsert KEY=VALUE lines into an env-file body, preserving all other lines/comments. */
function upsertEnvBody(body: string, vars: Record<string, string>): string {
  const lines = body.length ? body.split(/\r?\n/) : [];
  const remaining = new Map(Object.entries(vars));
  const out = lines.map((line) => {
    const m = /^(\s*)([A-Z0-9_]+)\s*=/.exec(line);
    const key = m?.[2];
    if (key && remaining.has(key)) {
      const val = remaining.get(key)!;
      remaining.delete(key);
      return `${key}=${val}`;
    }
    return line;
  });
  // Append any managed vars that weren't already present.
  for (const [key, val] of remaining) out.push(`${key}=${val}`);
  return out.join('\n');
}

export interface EngineSyncResult {
  enabled: boolean;
  wroteEnv: boolean;
  restarted: boolean;
  providersApplied: LlmProviderId[];
  providersCleared: LlmProviderId[];
  detail?: string;
  error?: string;
}

/** Load an org's firm-default LlmSettings row (for enabled set + model choices). */
async function loadOrgSettings(orgId: string): Promise<LlmSettings | null> {
  const svc = serviceClient();
  const { data } = await svc
    .from('llm_settings')
    .select('*')
    .eq('org_id', orgId)
    .is('engagement_id', null)
    .maybeSingle();
  if (!data) return null;
  const r = data as Record<string, unknown>;
  const enabled = r.enabled_providers as string[] | null | undefined;
  return {
    provider: r.provider as LlmProviderId,
    model: r.model as string,
    embeddingModel: (r.embedding_model as string) ?? null,
    mode: r.mode as 'public' | 'private',
    baseUrl: (r.base_url as string) ?? null,
    enabledProviders: Array.isArray(enabled) && enabled.length > 0 ? (enabled as LlmProviderId[]) : undefined,
    providerModels: (r.provider_models as LlmSettings['providerModels']) ?? {},
    routingStrategy: (r.routing_strategy as LlmSettings['routingStrategy']) ?? 'failover',
  };
}

/**
 * Rewrite the engine env + recreate the container from the org's current settings.
 * Enabled providers with a resolvable key are written; every other managed var is
 * cleared so a de-selected provider has no usable credential in the engine.
 */
export async function syncEngineForOrg(orgId: string): Promise<EngineSyncResult> {
  const base: EngineSyncResult = {
    enabled: engineSyncEnabled(),
    wroteEnv: false,
    restarted: false,
    providersApplied: [],
    providersCleared: [],
  };
  if (!engineSyncEnabled()) return { ...base, detail: 'engine sync disabled (ENGINE_SYNC_ENABLED!=true)' };

  try {
    const settings = await loadOrgSettings(orgId);
    const enabledSet = new Set<LlmProviderId>(
      settings?.enabledProviders ?? (Object.keys(PROVIDERS) as LlmProviderId[]),
    );
    const resolver = await loadOrgSecrets(orgId);
    const statuses = await providerKeyStatuses(orgId);
    const statusByProvider = new Map(statuses.map((s) => [s.provider, s]));

    // Start every managed var empty; enabled providers fill theirs back in.
    const vars: Record<string, string> = {};
    for (const v of managedVars()) vars[v] = '';

    const applied: LlmProviderId[] = [];
    const cleared: LlmProviderId[] = [];
    for (const provider of Object.keys(ENGINE_ENV_MAP) as LlmProviderId[]) {
      const map = ENGINE_ENV_MAP[provider];
      const def = PROVIDERS[provider];
      const status = statusByProvider.get(provider);
      const key = def.secretEnv ? resolver.get(def.secretEnv) : undefined;
      const usable = enabledSet.has(provider) && (status?.configured ?? false);
      if (!usable) {
        cleared.push(provider);
        continue;
      }
      if (map.keyVar && key) vars[map.keyVar] = key;
      // Use the engine-appropriate default URL (e.g. .../v1) UNLESS the tenant stored a
      // custom base URL for this provider. status.baseUrl always falls back to the
      // registry default (no /v1), so read the custom value from the resolver instead.
      const customUrl = def.baseUrlEnv ? resolver.get(def.baseUrlEnv) : undefined;
      if (map.urlVar) vars[map.urlVar] = customUrl ?? map.defaultUrl ?? def.defaultBaseUrl ?? '';
      if (map.modelVar) vars[map.modelVar] = settings?.providerModels?.[provider]?.primaryModel ?? def.defaultModel;
      if (map.providerVar) vars[map.providerVar] = 'openai'; // custom slot speaks OpenAI-compatible
      applied.push(provider);
    }

    // Patch the engine .env (preserve everything we don't manage).
    const envPath = engineEnvPath();
    let existing = '';
    try {
      existing = await readFile(envPath, 'utf8');
    } catch {
      /* no existing file — create a fresh one with just the managed vars */
    }
    await writeFile(envPath, upsertEnvBody(existing, vars), 'utf8');
    base.wroteEnv = true;
    base.providersApplied = applied;
    base.providersCleared = cleared;

    // Recreate the container so it re-reads the env (restart alone won't re-interpolate).
    if (process.env.ENGINE_SYNC_RESTART !== 'false') {
      try {
        await execFileAsync('docker', ['compose', 'up', '-d', '--no-deps', 'pentagi'], {
          cwd: engineDir(),
          timeout: 180_000,
        });
        base.restarted = true;
      } catch (e) {
        base.detail = `env written; container recreate failed: ${(e as Error).message}`;
        return base;
      }
    }
    base.detail = `applied ${applied.join(', ') || 'none'}; cleared ${cleared.join(', ') || 'none'}`;
    return base;
  } catch (e) {
    return { ...base, error: (e as Error).message };
  }
}
