/**
 * RedCell control-plane gateway. The only path from web → control plane. Handles
 * LLM configuration + live provider validation server-side (secrets never reach the
 * browser). Will grow to host run dispatch (the web→engine gateway) in M2.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createHmac } from 'node:crypto';
import { config as loadEnv } from 'dotenv';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import {
  PROVIDER_LIST,
  ALL_PROVIDER_IDS,
  defaultSettingsFor,
  envSecretResolver,
  resolveEffectiveLlm,
  type LlmProviderId,
  type LlmSettings,
} from '@redcell/llm';
import { authenticate, canOperate, isAdminRole, type AuthContext } from './auth.ts';
import { serviceClient } from './supabase.ts';
import { validateProvider } from './llm/validate.ts';
import { listModels } from './llm/models.ts';
import { loadOrgSecrets, providerKeyStatuses } from './secrets/keystore.ts';
import { syncEngineForOrg } from './engine/sync.ts';
import {
  STARTER_PROFILES,
  compileProfile,
  starterProfile,
  type ComplianceProfile,
} from '@redcell/compliance';
import { executeRun, resumeRun } from './runs/executor.ts';
import { putUserInput, getFlowTasks, stopFlow } from './engine/client.ts';
import { terminateFlowContainers } from './engine/containers.ts';
import { generateReport, type ReportTemplate } from './reports/generate.ts';
import { loadEngagementProfile, profileFromRow } from './compliance/store.ts';
import { discoverHosts, validateRange } from './discovery/scan.ts';
import { encryptSecret } from './secrets/vault.ts';
import { MODULES } from '@redcell/sessions';
import {
  closeSession,
  gateCommand,
  openSession,
  submitCommand,
} from './sessions/service.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env') });

const resolver = envSecretResolver(process.env);
const app = Fastify({ logger: false });
await app.register(cors, { origin: true });

// ── auth hook ──────────────────────────────────────────────────────────────
declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

async function requireAuth(req: import('fastify').FastifyRequest): Promise<AuthContext | null> {
  const ctx = await authenticate(req.headers['authorization']);
  req.auth = ctx ?? undefined;
  return ctx;
}

function rowToSettings(r: Record<string, unknown> | null): LlmSettings | null {
  if (!r) return null;
  const enabled = r.enabled_providers as string[] | null | undefined;
  return {
    provider: r.provider as LlmProviderId,
    model: r.model as string,
    embeddingModel: (r.embedding_model as string) ?? null,
    mode: r.mode as 'public' | 'private',
    baseUrl: (r.base_url as string) ?? null,
    // null/absent column → all providers enabled (backwards-compatible).
    enabledProviders:
      Array.isArray(enabled) && enabled.length > 0
        ? (enabled as LlmProviderId[])
        : [...ALL_PROVIDER_IDS],
    providerModels:
      (r.provider_models as LlmSettings['providerModels']) ?? {},
    routingStrategy: (r.routing_strategy as LlmSettings['routingStrategy']) ?? 'failover',
  };
}

// ── routes ───────────────────────────────────────────────────────────────
app.get('/api/health', async () => ({ ok: true, service: 'control-plane' }));

// Which providers exist + whether their secret is configured (no secret values).
// When orgId is supplied, `configured` reflects the tenant's Supabase-stored key (or
// env fallback); without it, only env presence is reported.
app.get('/api/llm/providers', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  const statuses =
    q.orgId && ctx.hasOrg(q.orgId) ? await providerKeyStatuses(q.orgId) : null;
  const statusByProvider = new Map((statuses ?? []).map((s) => [s.provider, s]));
  const providers = PROVIDER_LIST.map((p) => {
    const st = statusByProvider.get(p.id);
    return {
      id: p.id,
      label: p.label,
      kind: p.kind,
      defaultModel: p.defaultModel,
      defaultEmbedding: p.defaultEmbedding ?? null,
      supportsEmbedding: p.supportsEmbedding,
      // configured = tenant/env key present (or keyless local provider)
      configured: st ? st.configured : p.secretEnv ? resolver.has(p.secretEnv) : true,
      keySource: st?.source ?? null,
      baseUrl: st?.baseUrl ?? p.defaultBaseUrl ?? null,
      secretEnv: p.secretEnv,
    };
  });
  return { providers };
});

// Live "test connection" — real API call using the tenant's stored key (env fallback).
app.post('/api/llm/validate', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx || ctx.memberships.length === 0) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as { settings?: LlmSettings; orgId?: string };
  if (!body.settings?.provider) return reply.code(400).send({ error: 'settings required' });
  // Use the org's Supabase-stored keys when we can scope to a tenant; else env only.
  const res =
    body.orgId && ctx.hasOrg(body.orgId) ? await loadOrgSecrets(body.orgId) : resolver;
  const result = await validateProvider(body.settings, res);
  return result;
});

// ── Provider API keys (stored ENCRYPTED in Supabase; never returned in plaintext) ──
// Per-provider key status for the settings UI — presence + source + base URL only.
app.get('/api/llm/keys', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const keys = await providerKeyStatuses(q.orgId);
  return { keys };
});

// Set/replace a provider's API key and/or base URL (admin/lead). Encrypts at rest and
// triggers an engine sync so PentAGI picks up the new credential.
app.put('/api/llm/keys', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as {
    orgId?: string;
    provider?: LlmProviderId;
    apiKey?: string | null;
    baseUrl?: string | null;
  };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.provider || !ALL_PROVIDER_IDS.includes(body.provider)) {
    return reply.code(400).send({ error: 'valid provider required' });
  }
  const svc = serviceClient();
  // Preserve an existing encrypted key when the caller only edits the URL (apiKey undefined).
  const { data: existing } = await svc
    .from('llm_provider_keys')
    .select('api_key_enc')
    .eq('org_id', body.orgId)
    .eq('provider', body.provider)
    .maybeSingle();
  const keyProvided = typeof body.apiKey === 'string' && body.apiKey.trim() !== '';
  const api_key_enc = keyProvided
    ? encryptSecret(body.apiKey!.trim())
    : body.apiKey === null
      ? null // explicit clear
      : ((existing as { api_key_enc?: string } | null)?.api_key_enc ?? null);

  const { error } = await svc.from('llm_provider_keys').upsert(
    {
      org_id: body.orgId,
      provider: body.provider,
      api_key_enc,
      base_url: body.baseUrl ?? null,
      updated_by: ctx.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'org_id,provider' },
  );
  if (error) return reply.code(400).send({ error: error.message });

  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: null,
    actor: ctx.userId,
    action: 'llm.key.update',
    decision: 'allowed',
    subject: body.provider,
    meta: { key_changed: keyProvided, base_url_set: !!body.baseUrl },
  });
  // Propagate to the engine (best-effort; never rolls back the stored change).
  const sync = await syncEngineForOrg(body.orgId).catch((e) => ({ error: (e as Error).message }));
  return { ok: true, engineSync: sync };
});

// Remove a provider's stored key + URL (admin/lead). Triggers an engine sync (the
// engine's var for this provider is cleared, so it can no longer use it).
app.delete('/api/llm/keys/:provider', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { provider } = req.params as { provider: LlmProviderId };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(q.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  await svc.from('llm_provider_keys').delete().eq('org_id', q.orgId).eq('provider', provider);
  await svc.from('audit_events').insert({
    org_id: q.orgId,
    engagement_id: null,
    actor: ctx.userId,
    action: 'llm.key.delete',
    decision: 'allowed',
    subject: provider,
  });
  const sync = await syncEngineForOrg(q.orgId).catch((e) => ({ error: (e as Error).message }));
  return { ok: true, engineSync: sync };
});

// Live model discovery — asks the provider which models the tenant's key can use.
app.get('/api/llm/models', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; provider?: LlmProviderId };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!q.provider || !ALL_PROVIDER_IDS.includes(q.provider)) {
    return reply.code(400).send({ error: 'valid provider required' });
  }
  const res = await loadOrgSecrets(q.orgId);
  const result = await listModels(q.provider, res);
  return result;
});

// Effective settings for an org (optionally intersected with an engagement override).
app.get('/api/llm/settings', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; engagementId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });

  const svc = serviceClient();
  const { data: rows } = await svc
    .from('llm_settings')
    .select('*')
    .eq('org_id', q.orgId);
  const all = (rows ?? []) as Array<Record<string, unknown>>;
  const orgDefaultRow = all.find((r) => r.engagement_id == null) ?? null;
  const orgDefault = rowToSettings(orgDefaultRow) ?? defaultSettingsFor('anthropic');
  const engRow = q.engagementId ? all.find((r) => r.engagement_id === q.engagementId) : null;
  const effective = resolveEffectiveLlm(orgDefault, rowToSettings(engRow ?? null));
  return { orgDefault, engagementOverride: rowToSettings(engRow ?? null), effective };
});

// Upsert the org default (admin/lead only).
app.put('/api/llm/settings', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as {
    orgId?: string;
    engagementId?: string | null;
    settings?: LlmSettings;
  };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  const s = body.settings;
  if (!s?.provider || !s.model) return reply.code(400).send({ error: 'settings required' });

  // Governance: the active provider must be within the enabled allowlist.
  const enabled =
    Array.isArray(s.enabledProviders) && s.enabledProviders.length > 0
      ? s.enabledProviders
      : [...ALL_PROVIDER_IDS];
  if (!enabled.includes(s.provider)) {
    return reply.code(400).send({ error: 'active provider is disabled' });
  }

  const svc = serviceClient();
  const row = {
    org_id: body.orgId,
    engagement_id: body.engagementId ?? null,
    provider: s.provider,
    model: s.model,
    embedding_model: s.embeddingModel ?? null,
    mode: s.mode,
    base_url: s.baseUrl ?? null,
    enabled_providers: enabled,
    provider_models: s.providerModels ?? {},
    routing_strategy: s.routingStrategy === 'balanced' ? 'balanced' : 'failover',
    updated_at: new Date().toISOString(),
  };
  // The llm_settings unique indexes are PARTIAL (org default vs per-engagement), which
  // Postgres ON CONFLICT can't target — so select-then-update/insert instead of upsert.
  let findQuery = svc.from('llm_settings').select('id').eq('org_id', body.orgId);
  findQuery = body.engagementId
    ? findQuery.eq('engagement_id', body.engagementId)
    : findQuery.is('engagement_id', null);
  const { data: existingSettings } = await findQuery.maybeSingle();
  const { error } = existingSettings
    ? await svc.from('llm_settings').update(row).eq('id', (existingSettings as { id: string }).id)
    : await svc.from('llm_settings').insert(row);
  if (error) return reply.code(400).send({ error: error.message });

  // Audit the configuration change (immutable trail).
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: body.engagementId ?? null,
    actor: ctx.userId,
    action: 'llm.settings.update',
    decision: 'allowed',
    subject: `${s.provider}:${s.model}`,
    meta: { mode: s.mode, enabled_providers: enabled, routing: row.routing_strategy },
  });
  // A firm-default change (toggles/models) re-syncs the engine so PentAGI's available
  // providers match the allowlist. Per-engagement overrides don't touch engine env.
  let engineSync: unknown = undefined;
  if (!body.engagementId) {
    engineSync = await syncEngineForOrg(body.orgId).catch((e) => ({ error: (e as Error).message }));
  }
  return { ok: true, engineSync };
});

// ── Authorization (signed RoE) — server-side signing only ─────────────────
// The authorizations table is service_role-write-only (migration 0005), so the
// "signature" can no longer be self-manufactured client-side. Only a lead+ can
// grant, the signature is a server HMAC the client can't forge, and it's audited.
function serverSignature(payload: Record<string, unknown>): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'dev-signing-key';
  return 'rc-hmac-sha256:' + createHmac('sha256', key).update(JSON.stringify(payload)).digest('hex');
}

app.post('/api/engagements/:id/authorization', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as {
    orgId?: string;
    approver_name?: string;
    approver_email?: string;
    evidence_url?: string;
    valid_from?: string;
    valid_to?: string;
  };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.approver_name || !body.approver_email) {
    return reply.code(400).send({ error: 'approver name + email required' });
  }
  const svc = serviceClient();
  const { data: eng } = await svc
    .from('engagements')
    .select('id')
    .eq('id', id)
    .eq('org_id', body.orgId)
    .maybeSingle();
  if (!eng) return reply.code(404).send({ error: 'engagement not found' });

  const validFrom = body.valid_from ? new Date(body.valid_from).toISOString() : null;
  const validTo = body.valid_to ? new Date(body.valid_to).toISOString() : null;
  const signature = serverSignature({
    engagementId: id,
    approver_email: body.approver_email,
    validFrom,
    validTo,
    signed_by: ctx.userId,
    at: new Date().toISOString(),
  });
  const row = {
    org_id: body.orgId,
    engagement_id: id,
    status: 'authorized' as const,
    approver_name: body.approver_name,
    approver_email: body.approver_email,
    evidence_url: body.evidence_url ?? null,
    signature,
    valid_from: validFrom,
    valid_to: validTo,
  };
  // Upsert the engagement's authorization (latest wins for the dispatch gate).
  const { data: existing } = await svc
    .from('authorizations')
    .select('id')
    .eq('engagement_id', id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const resp = existing
    ? await svc.from('authorizations').update(row).eq('id', (existing as { id: string }).id)
    : await svc.from('authorizations').insert(row);
  if (resp.error) return reply.code(400).send({ error: resp.error.message });

  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: id,
    actor: ctx.userId,
    action: 'authorization.grant',
    decision: 'allowed',
    subject: body.approver_email,
    meta: { signed_by: ctx.userId, valid_to: validTo },
  });
  return { ok: true };
});

app.post('/api/engagements/:id/authorization/revoke', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  const { data: latest } = await svc
    .from('authorizations')
    .select('id')
    .eq('engagement_id', id)
    .eq('org_id', body.orgId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!latest) return reply.code(404).send({ error: 'no authorization to revoke' });
  await svc.from('authorizations').update({ status: 'revoked' }).eq('id', (latest as { id: string }).id);
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: id,
    actor: ctx.userId,
    action: 'authorization.revoke',
    decision: 'allowed',
    subject: id,
  });
  return { ok: true };
});

// ── Network discovery (find active machines to scope) ────────────────────
app.post('/api/engagements/:id/discover', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; cidr?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.cidr) return reply.code(400).send({ error: 'cidr required' });
  const check = validateRange(body.cidr);
  if (!check.ok) return reply.code(400).send({ error: check.reason });
  const svc = serviceClient();
  try {
    const hosts = await discoverHosts(body.cidr);
    await svc.from('audit_events').insert({
      org_id: body.orgId,
      engagement_id: id,
      actor: ctx.userId,
      action: 'discovery.scan',
      decision: 'allowed',
      subject: body.cidr,
      meta: { hosts: hosts.length, live: hosts.map((h) => h.ip) },
    });
    return { hosts };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

// ── Runs (governed dispatch → engine adapter) ────────────────────────────
// Dispatch a run. The DB dispatch gate (migration 0003) is the hard enforcement:
// insert fails unless the engagement has a valid signed authorization + in-scope
// target. We surface that as 422 rather than 500.
app.post('/api/runs', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as { orgId?: string; engagementId?: string; objective?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.engagementId || !body.objective) {
    return reply.code(400).send({ error: 'engagementId + objective required' });
  }
  const svc = serviceClient();
  const { data, error } = await svc
    .from('runs')
    .insert({
      org_id: body.orgId,
      engagement_id: body.engagementId,
      objective: body.objective,
      status: 'queued',
    })
    .select('id')
    .single();
  if (error) {
    // The BEFORE INSERT trigger blocks dispatch without auth+scope.
    if (/dispatch blocked/i.test(error.message)) {
      return reply.code(422).send({ error: 'not authorized to dispatch', detail: error.message });
    }
    return reply.code(400).send({ error: error.message });
  }
  const runId = (data as { id: string }).id;
  // Execute asynchronously; the client polls GET /api/runs/:id.
  executeRun(runId).catch((e) => console.error('run executor failed', runId, e));
  return reply.code(202).send({ runId, status: 'queued' });
});

app.get('/api/runs', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; engagementId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  let query = svc
    .from('runs')
    .select('id, engagement_id, objective, status, created_at')
    .eq('org_id', q.orgId)
    .order('created_at', { ascending: false });
  if (q.engagementId) query = query.eq('engagement_id', q.engagementId);
  const { data } = await query;
  return { runs: data ?? [] };
});

// HITL gate decision — approve/deny a run paused awaiting approval (admin/lead).
app.post('/api/runs/:id/gate', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; decision?: 'approve' | 'deny' };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (body.decision !== 'approve' && body.decision !== 'deny') {
    return reply.code(400).send({ error: 'decision must be approve|deny' });
  }
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('id, status')
    .eq('id', id)
    .eq('org_id', body.orgId)
    .maybeSingle();
  if (!run) return reply.code(404).send({ error: 'not found' });
  if (run.status !== 'awaiting_approval') {
    return reply.code(409).send({ error: `run is ${run.status}, not awaiting approval` });
  }
  const grant = typeof (body as { grant?: string }).grant === 'string'
    ? (body as { grant: string }).grant.slice(0, 200)
    : null;
  resumeRun(id, body.decision === 'approve', grant).catch((e) =>
    console.error('resume failed', id, e),
  );
  return reply.code(202).send({ ok: true });
});

// Operator interaction — send input into the run's live engine flow (the human
// driving/interacting with the running pentest + any obtained shell). Admin/lead.
app.post('/api/runs/:id/input', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; input?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canOperate(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'operator role required' });
  if (!body.input) return reply.code(400).send({ error: 'input required' });
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('engine_ref, engagement_id')
    .eq('id', id)
    .eq('org_id', body.orgId)
    .maybeSingle();
  const flowId = (run as { engine_ref?: string } | null)?.engine_ref;
  if (!flowId) return reply.code(409).send({ error: 'run has no live engine flow' });

  // The engine accepts injected input only at a flow-worker cycle boundary
  // (flowWorker.PutInput blocks on its input channel until the current agent step
  // finishes). We must NOT hold the operator's HTTP request open for that long, so we
  // race the delivery: if it lands fast, report "delivered"; otherwise report "queued"
  // and let the delivery complete in the background — it reaches the flow at its next step.
  const delivery = putUserInput(flowId, body.input);
  const outcome = await Promise.race([
    delivery.then(() => 'delivered' as const).catch((e) => ({ err: (e as Error).message })),
    new Promise<'queued'>((r) => setTimeout(() => r('queued'), 8000)),
  ]);
  // Ensure a later rejection of the backgrounded promise never crashes the process.
  delivery.catch(() => {});
  if (typeof outcome === 'object') return reply.code(400).send({ error: outcome.err });

  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: (run as { engagement_id: string }).engagement_id,
    actor: ctx.userId,
    action: 'engine.operator_input',
    decision: 'allowed',
    subject: body.input.slice(0, 200),
    meta: { run_id: id, flow_id: flowId, delivery: outcome },
  });
  return { ok: true, delivery: outcome };
});

app.get('/api/runs/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  const { id } = req.params as { id: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('id, engagement_id, objective, status, created_at')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  if (!run) return reply.code(404).send({ error: 'not found' });
  const { data: findings } = await svc
    .from('findings')
    .select('id, title, severity, status, target, cve, evidence, created_at')
    .eq('run_id', id)
    .order('created_at', { ascending: true });
  // Activity = audit events tagged with this run_id.
  const { data: activity } = await svc
    .from('audit_events')
    .select('id, action, decision, subject, meta, created_at')
    .eq('org_id', q.orgId)
    .contains('meta', { run_id: id })
    .order('created_at', { ascending: true });
  return { run, findings: findings ?? [], activity: activity ?? [] };
});

// Pause or stop a running run: stop the engine flow AND force-terminate its sandbox
// containers, then set the run's control status. Operators (lead+) may do this. Both
// actions tear the flow down; 'pause' just labels it distinctly (not natively resumable —
// re-dispatch to continue). Idempotent on already-terminal runs.
const ACTIVE_RUN_STATES = ['queued', 'running', 'awaiting_approval', 'rescheduling'];
app.post('/api/runs/:id/stop', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; action?: 'stop' | 'pause' };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canOperate(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'operator role required' });
  const action = body.action === 'pause' ? 'pause' : 'stop';
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('id, engagement_id, engine_ref, status')
    .eq('id', id)
    .eq('org_id', body.orgId)
    .maybeSingle();
  if (!run) return reply.code(404).send({ error: 'not found' });
  const status = (run as { status: string }).status;
  const engineRef = (run as { engine_ref?: string | null }).engine_ref ?? null;
  const engagementId = (run as { engagement_id: string }).engagement_id;

  // Set the control status FIRST so the run poller sees it and stops touching the run.
  const newStatus = action === 'pause' ? 'paused' : 'cancelled';
  if (ACTIVE_RUN_STATES.includes(status)) {
    await svc.from('runs').update({ status: newStatus }).eq('id', id).eq('org_id', body.orgId);
  }
  // Stop the engine flow, then force-terminate its sandbox containers (both best-effort).
  if (engineRef) await stopFlow(engineRef).catch(() => {});
  const teardown = await terminateFlowContainers(engineRef);

  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: engagementId,
    actor: ctx.userId,
    action: action === 'pause' ? 'run.pause' : 'run.stop',
    decision: 'allowed',
    subject: `${action} run ${id.slice(0, 8)}`,
    meta: { run_id: id, flow_id: engineRef, containers_removed: teardown.removed, teardown_error: teardown.error ?? null },
  });
  return reply.code(200).send({
    ok: true,
    status: newStatus,
    flowId: engineRef,
    containersRemoved: teardown.removed,
    teardownError: teardown.error ?? null,
  });
});

// Delete a run and everything it produced (its findings + its activity trail). A live
// engine flow is stopped first (best-effort). Admin/lead only; the deletion is audited.
app.delete('/api/runs/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(q.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('id, engagement_id, engine_ref, objective')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  if (!run) return reply.code(404).send({ error: 'not found' });
  // Stop a live engine flow so we don't orphan a running PentAGI flow — but TIME-BOX it: stopping a
  // stale/detached flow can hang, which would leave the DELETE request (and the UI row) pending
  // forever ("shades but never removes"). Never let engine state block the deletion.
  const engineRef = (run as { engine_ref?: string | null }).engine_ref ?? null;
  if (engineRef) {
    await Promise.race([
      stopFlow(engineRef).catch(() => {}),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    terminateFlowContainers(engineRef).catch(() => {}); // best-effort, don't await
  }
  // findings.run_id is ON DELETE SET NULL, and audit events link via meta.run_id (no FK),
  // so remove both explicitly for a clean, complete deletion.
  await svc.from('findings').delete().eq('run_id', id).eq('org_id', q.orgId);
  await svc.from('audit_events').delete().eq('org_id', q.orgId).contains('meta', { run_id: id });
  const { error } = await svc.from('runs').delete().eq('id', id).eq('org_id', q.orgId);
  if (error) return reply.code(400).send({ error: error.message });
  // Deletion record (survives the run's activity purge above).
  await svc.from('audit_events').insert({
    org_id: q.orgId,
    engagement_id: (run as { engagement_id: string }).engagement_id,
    actor: ctx.userId,
    action: 'run.delete',
    decision: 'allowed',
    subject: String((run as { objective?: string }).objective ?? id).slice(0, 200),
    meta: { deleted_run_id: id },
  });
  return { ok: true };
});

// Delete an entire engagement and ALL of its data. Most children (scope_targets,
// authorizations, runs, findings, reports, connections, sessions+commands, credentials,
// llm_settings override) are removed by ON DELETE CASCADE; audit_events use ON DELETE
// SET NULL, so they're purged explicitly first. Live engine flows are stopped. Admin/lead
// only; irreversible. A single org-level deletion record is kept.
app.delete('/api/engagements/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(q.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  const { data: eng } = await svc
    .from('engagements')
    .select('id, name')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  if (!eng) return reply.code(404).send({ error: 'not found' });

  // Stop any live engine flows for this engagement's runs (best-effort — don't orphan them).
  const { data: runs } = await svc
    .from('runs')
    .select('engine_ref')
    .eq('engagement_id', id)
    .eq('org_id', q.orgId);
  for (const r of runs ?? []) {
    const ref = (r as { engine_ref?: string | null }).engine_ref;
    if (ref) await stopFlow(ref).catch(() => {});
  }

  // audit_events are ON DELETE SET NULL — remove this engagement's trail explicitly so
  // nothing is left behind ("ensure it's all removed").
  await svc.from('audit_events').delete().eq('org_id', q.orgId).eq('engagement_id', id);

  // Delete the engagement — cascades every remaining child table.
  const { error } = await svc.from('engagements').delete().eq('id', id).eq('org_id', q.orgId);
  if (error) return reply.code(400).send({ error: error.message });

  // Org-level deletion record (the engagement no longer exists to attach it to).
  await svc.from('audit_events').insert({
    org_id: q.orgId,
    engagement_id: null,
    actor: ctx.userId,
    action: 'engagement.delete',
    decision: 'allowed',
    subject: (eng as { name: string }).name,
    meta: { deleted_engagement_id: id },
  });
  return { ok: true };
});

// ── Reports (run → finding → report) ─────────────────────────────────────
app.post('/api/reports', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as {
    orgId?: string;
    engagementId?: string;
    audience?: 'executive' | 'technical' | 'compliance' | 'client';
    templateId?: string;
  };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.engagementId) return reply.code(400).send({ error: 'engagementId required' });
  try {
    // A custom template (from the report builder) is stored in org_settings.reportTemplates.
    let template: ReportTemplate | undefined;
    if (body.templateId) {
      const svc = serviceClient();
      const { data } = await svc.from('org_settings').select('settings').eq('org_id', body.orgId).maybeSingle();
      const templates = ((data as { settings?: { reportTemplates?: ReportTemplate[] } } | null)?.settings?.reportTemplates) ?? [];
      template = templates.find((t) => t.id === body.templateId);
      if (!template) return reply.code(404).send({ error: 'report template not found' });
    }
    const id = await generateReport(body.orgId, body.engagementId, body.audience, template);
    return reply.code(201).send({ reportId: id });
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.get('/api/reports', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; engagementId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  let query = svc
    .from('reports')
    .select('id, engagement_id, audience, status, title, created_at')
    .eq('org_id', q.orgId)
    .order('created_at', { ascending: false });
  if (q.engagementId) query = query.eq('engagement_id', q.engagementId);
  const { data } = await query;
  return { reports: data ?? [] };
});

app.get('/api/reports/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  const { id } = req.params as { id: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data } = await svc
    .from('reports')
    .select('id, audience, status, title, content, created_at')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  if (!data) return reply.code(404).send({ error: 'not found' });
  return { report: data };
});

// ── Findings ─────────────────────────────────────────────────────────────
// Org-wide findings for the Findings Library + per-engagement triage board. Read is
// tenant-scoped; the engagement + client names are joined for display. Findings are
// service-role-write-only (RLS), so status transitions must come through the gateway.
const FINDING_STATUSES = [
  'open',
  'triaged',
  'confirmed',
  'remediating',
  'fixed',
  'accepted_risk',
  'false_positive',
] as const;
const canTriage = (role: string | null) =>
  ['owner', 'admin', 'lead', 'analyst', 'operator'].includes(role ?? '');

app.get('/api/findings', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; engagementId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  let query = svc
    .from('findings')
    .select(
      'id, engagement_id, run_id, title, severity, status, target, cve, created_at, engagements(name, clients(name))',
    )
    .eq('org_id', q.orgId)
    .order('created_at', { ascending: false });
  if (q.engagementId) query = query.eq('engagement_id', q.engagementId);
  const { data, error } = await query;
  if (error) return reply.code(400).send({ error: error.message });
  // Flatten the joined engagement/client names for the client.
  const findings = (data ?? []).map((f) => {
    const eng = (f as { engagements?: { name?: string; clients?: { name?: string } } }).engagements;
    return {
      id: f.id,
      engagement_id: f.engagement_id,
      run_id: f.run_id,
      title: f.title,
      severity: f.severity,
      status: f.status,
      target: f.target,
      cve: f.cve,
      created_at: f.created_at,
      engagement: eng?.name ?? null,
      client: eng?.clients?.name ?? null,
    };
  });
  return { findings };
});

app.patch('/api/findings/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; status?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canTriage(ctx.roleIn(body.orgId)))
    return reply.code(403).send({ error: 'triage role required' });
  if (!body.status || !FINDING_STATUSES.includes(body.status as (typeof FINDING_STATUSES)[number]))
    return reply.code(400).send({ error: `status must be one of ${FINDING_STATUSES.join(', ')}` });
  const svc = serviceClient();
  const { data: existing } = await svc
    .from('findings')
    .select('engagement_id, status, title')
    .eq('id', id)
    .eq('org_id', body.orgId)
    .maybeSingle();
  if (!existing) return reply.code(404).send({ error: 'not found' });
  const { error } = await svc
    .from('findings')
    .update({ status: body.status })
    .eq('id', id)
    .eq('org_id', body.orgId);
  if (error) return reply.code(400).send({ error: error.message });
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: (existing as { engagement_id: string }).engagement_id,
    actor: ctx.userId,
    action: 'finding.status',
    decision: 'allowed',
    subject: (existing as { title: string }).title.slice(0, 200),
    meta: { finding_id: id, from: (existing as { status: string }).status, to: body.status },
  });
  return { ok: true };
});

// ── Org members (Team tab) ─────────────────────────────────────────────────
// Firm members with access to the org, with their email + role. Emails come from
// GoTrue (service-role admin); memberships give the role. Any member may view.
app.get('/api/orgs/:orgId/members', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { orgId } = req.params as { orgId: string };
  if (!ctx.hasOrg(orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data: mems } = await svc
    .from('memberships')
    .select('user_id, role, created_at')
    .eq('org_id', orgId);
  // Resolve emails via GoTrue admin (paginated); build a small id→email map.
  const emailById = new Map<string, string>();
  try {
    const { data } = await svc.auth.admin.listUsers({ perPage: 200 });
    for (const u of data.users) emailById.set(u.id, u.email ?? '');
  } catch {
    /* email lookup best-effort; fall back to id */
  }
  const members = (mems ?? []).map((m) => ({
    user_id: m.user_id,
    email: emailById.get(m.user_id as string) ?? null,
    role: m.role,
    created_at: m.created_at,
  }));
  return { members };
});

// ── Org settings (Global Settings panels: engines, autonomy, branding) ──────
app.get('/api/orgs/:orgId/settings', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { orgId } = req.params as { orgId: string };
  if (!ctx.hasOrg(orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data } = await svc.from('org_settings').select('settings').eq('org_id', orgId).maybeSingle();
  return { settings: (data as { settings?: Record<string, unknown> } | null)?.settings ?? {} };
});

app.put('/api/orgs/:orgId/settings', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { orgId } = req.params as { orgId: string };
  if (!ctx.hasOrg(orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(orgId))) return reply.code(403).send({ error: 'role required' });
  const body = (req.body ?? {}) as { settings?: Record<string, unknown>; section?: string };
  if (!body.settings || typeof body.settings !== 'object')
    return reply.code(400).send({ error: 'settings object required' });
  const svc = serviceClient();
  // Merge the incoming partial into the stored bag so panels can save independently.
  const { data: existing } = await svc.from('org_settings').select('settings').eq('org_id', orgId).maybeSingle();
  const merged = { ...((existing as { settings?: Record<string, unknown> } | null)?.settings ?? {}), ...body.settings };
  const { error } = await svc
    .from('org_settings')
    .upsert({ org_id: orgId, settings: merged, updated_at: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) return reply.code(400).send({ error: error.message });
  await svc.from('audit_events').insert({
    org_id: orgId,
    engagement_id: null,
    actor: ctx.userId,
    action: 'settings.update',
    decision: 'allowed',
    subject: body.section ?? Object.keys(body.settings).join(','),
    meta: { keys: Object.keys(body.settings) },
  });
  return { ok: true, settings: merged };
});

// ── Credentials vault (authenticated scans) ────────────────────────────────
// The secret is encrypted at rest and NEVER returned to the browser (masked on read).
app.get('/api/engagements/:id/credentials', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  // Engagement-scoped credentials + firm-shared ones (engagement_id null).
  const { data } = await svc
    .from('credentials')
    .select('id, engagement_id, name, method, applies_to, scope, username, last_used_at, created_at')
    .eq('org_id', q.orgId)
    .or(`engagement_id.eq.${id},scope.eq.shared`)
    .order('created_at', { ascending: false });
  // secret is intentionally absent from the select — masked for display.
  return { credentials: (data ?? []).map((c) => ({ ...c, secret: '••••••••' })) };
});

app.post('/api/engagements/:id/credentials', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as {
    orgId?: string;
    name?: string;
    method?: string;
    applies_to?: string;
    scope?: 'engagement' | 'shared';
    username?: string;
    secret?: string;
  };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (!body.name || !body.method) return reply.code(400).send({ error: 'name + method required' });
  const svc = serviceClient();
  const { error } = await svc.from('credentials').insert({
    org_id: body.orgId,
    engagement_id: body.scope === 'shared' ? null : id,
    name: body.name,
    method: body.method,
    applies_to: body.applies_to ?? null,
    scope: body.scope ?? 'engagement',
    username: body.username ?? null,
    secret_enc: body.secret ? encryptSecret(body.secret) : null,
  });
  if (error) return reply.code(400).send({ error: error.message });
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    engagement_id: id,
    actor: ctx.userId,
    action: 'credential.add',
    decision: 'allowed',
    subject: `${body.name} (${body.method})`,
    meta: { scope: body.scope ?? 'engagement', applies_to: body.applies_to ?? null },
  });
  return reply.code(201).send({ ok: true });
});

app.delete('/api/credentials/:cid', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { cid } = req.params as { cid: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(q.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  await svc.from('credentials').delete().eq('id', cid).eq('org_id', q.orgId);
  return { ok: true };
});

// ── Run task tree (Run workspace) ──────────────────────────────────────────
// The engine's structured task/subtask tree for a run's flow — powers the workspace
// task-tree panel. Empty when the run has no engine flow (interim path) or engine off.
app.get('/api/runs/:id/tasks', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  const { id } = req.params as { id: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data: run } = await svc
    .from('runs')
    .select('engine_ref')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  const flowId = (run as { engine_ref?: string } | null)?.engine_ref;
  if (!flowId) return { tasks: [] };
  try {
    const tasks = await getFlowTasks(flowId);
    return { tasks };
  } catch {
    return { tasks: [] };
  }
});

// ── Compliance Profile Engine ────────────────────────────────────────────
// Built-in standard library (reference data — the firm instantiates into its org).
app.get('/api/compliance/library', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  return { profiles: STARTER_PROFILES };
});

// The org's instantiated profiles.
app.get('/api/compliance/profiles', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data } = await svc
    .from('compliance_profiles')
    .select('id, key, name, version, is_approved, data')
    .eq('org_id', q.orgId)
    .order('name');
  const profiles = (data ?? []).map((r) => {
    const p = profileFromRow(r as Record<string, unknown>);
    return {
      id: (r as { id: string }).id,
      key: p.key,
      name: p.name,
      version: p.version,
      class: p.class,
      is_approved: p.is_approved,
    };
  });
  return { profiles };
});

// Instantiate a starter, or add a custom profile (custom → not approved until reviewed).
app.post('/api/compliance/profiles', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const body = (req.body ?? {}) as { orgId?: string; key?: string; profile?: ComplianceProfile };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });

  let profile: ComplianceProfile | undefined;
  if (body.key) profile = starterProfile(body.key);
  else if (body.profile) profile = { ...body.profile, class: 'custom', is_approved: false };
  if (!profile) return reply.code(400).send({ error: 'unknown starter key or missing profile' });

  const svc = serviceClient();
  const { data, error } = await svc
    .from('compliance_profiles')
    .insert({
      org_id: body.orgId,
      key: profile.key,
      name: profile.name,
      version: profile.version,
      data: profile,
      is_approved: profile.is_approved,
    })
    .select('id')
    .single();
  if (error) return reply.code(400).send({ error: error.message });
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    actor: ctx.userId,
    action: 'compliance.profile.add',
    decision: 'allowed',
    subject: `${profile.key} (${profile.class})`,
    meta: { approved: profile.is_approved },
  });
  return reply.code(201).send({ id: (data as { id: string }).id, approved: profile.is_approved });
});

// Mandatory human review — approve a custom profile so its objectives become usable.
app.post('/api/compliance/profiles/:id/approve', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  const { error } = await svc
    .from('compliance_profiles')
    .update({ is_approved: true })
    .eq('id', id)
    .eq('org_id', body.orgId);
  if (error) return reply.code(400).send({ error: error.message });
  await svc.from('audit_events').insert({
    org_id: body.orgId,
    actor: ctx.userId,
    action: 'compliance.profile.approve',
    decision: 'allowed',
    subject: id,
  });
  return { ok: true };
});

// Assign a profile to an engagement (or clear with profileId=null).
app.put('/api/engagements/:id/profile', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; profileId?: string | null };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  const svc = serviceClient();
  // Guardrail: cannot assign an unapproved custom profile to an engagement.
  if (body.profileId) {
    const { data: prof } = await svc
      .from('compliance_profiles')
      .select('is_approved')
      .eq('id', body.profileId)
      .eq('org_id', body.orgId)
      .maybeSingle();
    if (!prof) return reply.code(404).send({ error: 'profile not found' });
    if (!(prof as { is_approved: boolean }).is_approved) {
      return reply.code(409).send({ error: 'profile pending human review — approve it first' });
    }
  }
  const { error } = await svc
    .from('engagements')
    .update({ profile_id: body.profileId ?? null })
    .eq('id', id)
    .eq('org_id', body.orgId);
  if (error) return reply.code(400).send({ error: error.message });
  return { ok: true };
});

// The compiled agent instruction for an engagement (viewable, not a black box).
app.get('/api/compliance/compile', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const q = req.query as { orgId?: string; engagementId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!q.engagementId) return reply.code(400).send({ error: 'engagementId required' });
  const profile = await loadEngagementProfile(q.engagementId);
  if (!profile) return { profile: null };
  const svc = serviceClient();
  const [{ data: eng }, { data: scopeRows }] = await Promise.all([
    svc.from('engagements').select('name').eq('id', q.engagementId).maybeSingle(),
    svc.from('scope_targets').select('value, in_scope').eq('engagement_id', q.engagementId),
  ]);
  const rows = (scopeRows ?? []) as Array<{ value: string; in_scope: boolean }>;
  try {
    const compiled = compileProfile(profile, {
      engagementName: (eng as { name?: string } | null)?.name ?? 'Engagement',
      scopeInScope: rows.filter((s) => s.in_scope).map((s) => s.value),
      scopeOutOfScope: rows.filter((s) => !s.in_scope).map((s) => s.value),
      budgetTokens: null,
    });
    // Every compile is written to the immutable audit log (COMPLIANCE.md guardrail).
    await svc.from('audit_events').insert({
      org_id: q.orgId,
      engagement_id: q.engagementId,
      actor: ctx.userId,
      action: 'compliance.compile.preview',
      decision: 'allowed',
      subject: compiled.standard,
      meta: { profile_version: compiled.profileVersion, instruction_hash: compiled.instructionHash },
    });
    return { profile: { key: profile.key, name: profile.name, class: profile.class }, compiled };
  } catch (e) {
    // Custom profile pending review — surface as a blocked state, not an error page.
    return reply.code(409).send({ error: (e as Error).message, pendingApproval: true });
  }
});

// ── Sessions (operator takeover — governed) ──────────────────────────────
app.get('/api/sessions/catalog', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  return { modules: MODULES };
});

app.post('/api/engagements/:id/sessions', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; target?: string; broker?: string; candidateId?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canOperate(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'operator role required' });
  if (!body.target) return reply.code(400).send({ error: 'target required' });
  const res = await openSession(body.orgId, id, body.target, body.broker ?? 'pentagi', body.candidateId ?? null);
  if (!res.ok) return reply.code(422).send({ error: res.error });
  return reply.code(201).send({ sessionId: res.sessionId });
});

// Exploit candidates the PentAGI agent surfaced for approval → the "select a vuln to exploit"
// list on the Sessions page. Read-only; members of the org may read (RLS also enforces this).
app.get('/api/engagements/:id/exploit-candidates', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string; target?: string; status?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  let query = svc
    .from('exploit_candidates')
    .select('id, target, label, rationale, approach, severity, status, finding_id, created_at')
    .eq('org_id', q.orgId)
    .eq('engagement_id', id)
    .eq('status', q.status ?? 'proposed')
    .order('severity', { ascending: true })
    .order('created_at', { ascending: false });
  if (q.target) query = query.eq('target', q.target);
  const { data } = await query;
  return { candidates: data ?? [] };
});

app.get('/api/engagements/:id/sessions', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data } = await svc
    .from('sessions')
    .select('id, broker, target, status, control_mode, created_at')
    .eq('org_id', q.orgId)
    .eq('engagement_id', id)
    .order('created_at', { ascending: false });
  return { sessions: data ?? [] };
});

app.get('/api/sessions/:id', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const q = req.query as { orgId?: string };
  if (!q.orgId || !ctx.hasOrg(q.orgId)) return reply.code(403).send({ error: 'forbidden' });
  const svc = serviceClient();
  const { data: session } = await svc
    .from('sessions')
    .select('id, broker, target, status, control_mode, created_at')
    .eq('id', id)
    .eq('org_id', q.orgId)
    .maybeSingle();
  if (!session) return reply.code(404).send({ error: 'not found' });
  const { data: commands } = await svc
    .from('session_commands')
    .select('id, command, module, action_class, decision, status, reason, output, created_at')
    .eq('session_id', id)
    .order('created_at', { ascending: true });
  return { session, commands: commands ?? [] };
});

app.post('/api/sessions/:id/commands', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string; command?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canOperate(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'operator role required' });
  if (!body.command) return reply.code(400).send({ error: 'command required' });
  const res = await submitCommand(body.orgId, id, body.command);
  if ('error' in res) return reply.code(400).send(res);
  return res;
});

app.post('/api/session-commands/:cid/gate', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { cid } = req.params as { cid: string };
  const body = (req.body ?? {}) as { orgId?: string; decision?: 'approve' | 'deny' };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!isAdminRole(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'role required' });
  if (body.decision !== 'approve' && body.decision !== 'deny') {
    return reply.code(400).send({ error: 'decision must be approve|deny' });
  }
  const res = await gateCommand(body.orgId, cid, body.decision === 'approve');
  if (!res.ok) return reply.code(409).send(res);
  return { ok: true };
});

app.post('/api/sessions/:id/close', async (req, reply) => {
  const ctx = await requireAuth(req);
  if (!ctx) return reply.code(401).send({ error: 'unauthorized' });
  const { id } = req.params as { id: string };
  const body = (req.body ?? {}) as { orgId?: string };
  if (!body.orgId || !ctx.hasOrg(body.orgId)) return reply.code(403).send({ error: 'forbidden' });
  if (!canOperate(ctx.roleIn(body.orgId))) return reply.code(403).send({ error: 'operator role required' });
  await closeSession(body.orgId, id);
  return { ok: true };
});

/**
 * Token-drain safeguard: on startup, reap orphaned runs. A gateway restart kills every run's poll
 * loop, so any run still marked active is now UNWATCHED — its engine flow would keep burning LLM
 * tokens with nobody polling it. Stop those flows + terminate their containers + mark the runs
 * stopped. (awaiting_approval runs are paused on a human gate and consume nothing, so leave them.)
 * Re-dispatch to resume a legitimately long assessment.
 */
async function reapOrphanedRuns(): Promise<void> {
  try {
    const svc = serviceClient();
    const { data } = await svc
      .from('runs')
      .select('id, engine_ref')
      .in('status', ['running', 'queued', 'rescheduling']);
    const orphans = (data ?? []) as { id: string; engine_ref: string | null }[];
    if (orphans.length === 0) return;
    console.log(`[reaper] stopping ${orphans.length} orphaned run(s) left active by a previous gateway`);
    for (const r of orphans) {
      if (r.engine_ref) {
        await Promise.race([stopFlow(r.engine_ref).catch(() => {}), new Promise((res) => setTimeout(res, 4000))]);
        await terminateFlowContainers(r.engine_ref).catch(() => {});
      }
      await svc.from('runs').update({ status: 'stopped' }).eq('id', r.id);
    }
  } catch (e) {
    console.error('[reaper] failed:', (e as Error).message);
  }
}

const port = Number(process.env.CONTROL_PLANE_PORT ?? 8787);
app.listen({ port, host: '0.0.0.0' }).then(() => {
  console.log(`control-plane gateway on http://localhost:${port}`);
  void reapOrphanedRuns();
});
