import { supabase } from './supabase.ts';
import { gateway } from './gateway.ts';

export interface Client {
  id: string;
  name: string;
  industry: string | null;
  created_at: string;
}

export interface Engagement {
  id: string;
  name: string;
  code: string | null;
  status: string;
  client_id: string;
  profile_id: string | null;
  type: string | null;
  cadence: string | null;
  lead: string | null;
  starts_on: string | null;
  ends_on: string | null;
  created_at: string;
}

// All reads/writes carry the user's JWT → RLS scopes to their orgs. We additionally
// filter by the active org so multi-org users see one tenant at a time.

export async function listClients(orgId: string): Promise<Client[]> {
  const { data, error } = await supabase
    .from('clients')
    .select('id, name, industry, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createClient(orgId: string, name: string, industry?: string): Promise<Client> {
  const { data, error } = await supabase
    .from('clients')
    .insert({ org_id: orgId, name, industry: industry || null })
    .select('id, name, industry, created_at')
    .single();
  if (error) throw error;
  return data;
}

export async function listEngagements(orgId: string): Promise<Engagement[]> {
  const { data, error } = await supabase
    .from('engagements')
    .select('id, name, code, status, client_id, profile_id, type, cadence, lead, starts_on, ends_on, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export interface EngagementMeta {
  type?: string | null;
  cadence?: string | null;
  lead?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
}

export async function createEngagement(
  orgId: string,
  clientId: string,
  name: string,
  meta: EngagementMeta = {},
): Promise<Engagement> {
  const { data, error } = await supabase
    .from('engagements')
    .insert({
      org_id: orgId,
      client_id: clientId,
      name,
      status: 'draft',
      type: meta.type ?? null,
      cadence: meta.cadence ?? 'one_off',
      lead: meta.lead ?? null,
      starts_on: meta.starts_on || null,
      ends_on: meta.ends_on || null,
    })
    .select('id, name, code, status, client_id, profile_id, type, cadence, lead, starts_on, ends_on, created_at')
    .single();
  if (error) throw error;
  return data;
}

/** Per-engagement override bag (Engagement Settings tab). Empty = inherit firm defaults. */
export interface EngagementSettings {
  autonomy?: 'supervised' | 'semi' | 'autonomous';
  model?: string;
  tokenBudget?: number;
}

export async function getEngagementSettings(engagementId: string): Promise<EngagementSettings> {
  const { data, error } = await supabase
    .from('engagements')
    .select('settings')
    .eq('id', engagementId)
    .maybeSingle();
  if (error) throw error;
  return ((data as { settings?: EngagementSettings } | null)?.settings ?? {}) as EngagementSettings;
}

/** Merge-patch the engagement's override bag. Pass null on a key to clear (reset to default). */
export async function updateEngagementSettings(
  engagementId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const current = await getEngagementSettings(engagementId);
  const next: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  const { error } = await supabase.from('engagements').update({ settings: next }).eq('id', engagementId);
  if (error) throw error;
}

/** Patch engagement metadata (wizard edits, cadence changes). User-writable under RLS. */
export async function updateEngagementMeta(engagementId: string, meta: EngagementMeta): Promise<void> {
  const patch: Record<string, unknown> = {};
  for (const k of ['type', 'cadence', 'lead', 'starts_on', 'ends_on'] as const)
    if (meta[k] !== undefined) patch[k] = meta[k] || null;
  const { error } = await supabase.from('engagements').update(patch).eq('id', engagementId);
  if (error) throw error;
}

/**
 * Delete an engagement and ALL of its data (scope, authorization, runs, findings,
 * reports, sessions, credentials, LLM overrides, and its audit trail). Irreversible.
 * Routed through the gateway (service-role cascade + live-flow teardown).
 */
export async function deleteEngagement(orgId: string, engagementId: string): Promise<void> {
  await gateway.del(`/api/engagements/${engagementId}?orgId=${orgId}`);
}

export async function getEngagement(id: string): Promise<Engagement | null> {
  const { data, error } = await supabase
    .from('engagements')
    .select('id, name, code, status, client_id, profile_id, type, cadence, lead, starts_on, ends_on, created_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export interface ScopeTarget {
  id: string;
  kind: 'cidr' | 'domain' | 'url' | 'host';
  value: string;
  in_scope: boolean;
  note: string | null;
}

export async function listScopeTargets(engagementId: string): Promise<ScopeTarget[]> {
  const { data, error } = await supabase
    .from('scope_targets')
    .select('id, kind, value, in_scope, note')
    .eq('engagement_id', engagementId)
    .order('in_scope', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function addScopeTarget(
  orgId: string,
  engagementId: string,
  t: { kind: ScopeTarget['kind']; value: string; in_scope: boolean },
): Promise<void> {
  const { error } = await supabase.from('scope_targets').insert({
    org_id: orgId,
    engagement_id: engagementId,
    kind: t.kind,
    value: t.value,
    in_scope: t.in_scope,
  });
  if (error) throw error;
}

export async function removeScopeTarget(id: string): Promise<void> {
  const { error } = await supabase.from('scope_targets').delete().eq('id', id);
  if (error) throw error;
}

export interface Authorization {
  id: string;
  status: 'draft' | 'awaiting' | 'authorized' | 'expired' | 'revoked';
  approver_name: string | null;
  approver_email: string | null;
  evidence_url: string | null;
  signature: string | null;
  valid_from: string | null;
  valid_to: string | null;
}

export async function getAuthorization(engagementId: string): Promise<Authorization | null> {
  const { data, error } = await supabase
    .from('authorizations')
    .select('id, status, approver_name, approver_email, evidence_url, signature, valid_from, valid_to')
    .eq('engagement_id', engagementId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export interface AuthorizationDraft {
  approver_name: string;
  approver_email: string;
  evidence_url: string;
  valid_from: string;
  valid_to: string;
}

/**
 * Sign the engagement's authorization VIA THE GATEWAY. The authorizations table is
 * service_role-write-only (migration 0005): the signature is generated server-side
 * (a client cannot forge it), only a lead+ may grant, and it's audited.
 */
export async function signAuthorization(
  orgId: string,
  engagementId: string,
  _existingId: string | null,
  draft: AuthorizationDraft,
): Promise<void> {
  await gateway.post(`/api/engagements/${engagementId}/authorization`, { orgId, ...draft });
}

export async function revokeAuthorization(orgId: string, engagementId: string): Promise<void> {
  await gateway.post(`/api/engagements/${engagementId}/authorization/revoke`, { orgId });
}

export async function counts(orgId: string) {
  const tables = ['engagements', 'clients', 'findings', 'runs'] as const;
  const results = await Promise.all(
    tables.map((t) =>
      supabase.from(t).select('id', { count: 'exact', head: true }).eq('org_id', orgId),
    ),
  );
  const [engagements, clients, findings, runs] = results.map((r) => r.count ?? 0);
  return { engagements, clients, findings, runs };
}

// ── Portfolio dashboard summary (firm-wide operational picture) ───────────────
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface PortfolioFinding {
  id: string;
  title: string;
  severity: Severity;
  engagement: string;
  client: string;
  created_at: string;
}

export interface AttentionItem {
  engagementId: string;
  engagement: string;
  client: string;
  tone: 'danger' | 'warning' | 'muted';
  label: string;
  note: string;
}

const ACTIVE_RUN = ['queued', 'running', 'awaiting_approval', 'rescheduling'];
const CLOSED_ENG = ['delivered', 'closed', 'archived'];

export async function portfolioSummary(orgId: string) {
  const [engRes, cliRes, findRes, runRes, critRes] = await Promise.all([
    supabase.from('engagements').select('id, name, status, client_id').eq('org_id', orgId),
    supabase.from('clients').select('id, name').eq('org_id', orgId),
    supabase
      .from('findings')
      .select('id, title, severity, status, engagement_id, created_at')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('runs').select('id, status, engagement_id').eq('org_id', orgId),
    supabase
      .from('findings')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .eq('severity', 'critical')
      .eq('status', 'open'),
  ]);

  const engagements = engRes.data ?? [];
  const clientName = new Map((cliRes.data ?? []).map((c) => [c.id, c.name]));
  const engById = new Map(engagements.map((e) => [e.id, e]));
  const runs = runRes.data ?? [];

  const activeEngagements = engagements.filter((e) => !CLOSED_ENG.includes(e.status)).length;
  const runsInProgress = runs.filter((r) => ACTIVE_RUN.includes(r.status)).length;
  const runsEngagements = new Set(
    runs.filter((r) => ACTIVE_RUN.includes(r.status)).map((r) => r.engagement_id),
  ).size;
  const openCriticals = critRes.count ?? 0;

  // Engagements needing attention — derived from live state, most-urgent first.
  const attention: AttentionItem[] = [];
  const critByEng = new Map<string, number>();
  for (const f of findRes.data ?? []) {
    if (f.severity === 'critical' && f.status === 'open')
      critByEng.set(f.engagement_id, (critByEng.get(f.engagement_id) ?? 0) + 1);
  }
  for (const r of runs) {
    if (r.status === 'awaiting_approval') {
      const e = engById.get(r.engagement_id);
      if (e)
        attention.push({
          engagementId: e.id,
          engagement: e.name,
          client: clientName.get(e.client_id) ?? '—',
          tone: 'warning',
          label: 'Approval',
          note: 'Run paused · agent awaiting HITL approval',
        });
    }
  }
  for (const [engId, n] of critByEng) {
    const e = engById.get(engId);
    if (e)
      attention.push({
        engagementId: e.id,
        engagement: e.name,
        client: clientName.get(e.client_id) ?? '—',
        tone: 'danger',
        label: 'Criticals open',
        note: `${n} critical finding${n > 1 ? 's' : ''} awaiting triage / report`,
      });
  }
  for (const e of engagements) {
    if (e.status === 'draft')
      attention.push({
        engagementId: e.id,
        engagement: e.name,
        client: clientName.get(e.client_id) ?? '—',
        tone: 'muted',
        label: 'Setup',
        note: 'Scope & authorization not yet complete',
      });
  }

  const latestFindings: PortfolioFinding[] = (findRes.data ?? []).map((f) => ({
    id: f.id,
    title: f.title,
    severity: f.severity as Severity,
    engagement: engById.get(f.engagement_id)?.name ?? '—',
    client: clientName.get(engById.get(f.engagement_id)?.client_id ?? '') ?? '—',
    created_at: f.created_at,
  }));

  // Dedupe: an engagement can produce the same attention label more than once (e.g. two
  // runs both awaiting approval) — collapse to one item per engagement+label so the list
  // has stable unique keys and no repeated rows.
  const seenAttention = new Set<string>();
  const dedupedAttention = attention.filter((a) => {
    const key = `${a.engagementId}-${a.label}`;
    if (seenAttention.has(key)) return false;
    seenAttention.add(key);
    return true;
  });

  return {
    kpis: { activeEngagements, runsInProgress, runsEngagements, openCriticals },
    attention: dedupedAttention.slice(0, 5),
    latestFindings,
  };
}
