import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill } from '@redcell/design-system';
import {
  PROVIDERS,
  ALL_PROVIDER_IDS,
  buildRoutePool,
  type LlmProviderId,
  type LlmSettings,
  type ProviderModelConfig,
  type RoutingStrategy,
  type ValidationResult,
} from '@redcell/llm';
import { useAuth } from '../auth/AuthProvider.tsx';
import { gateway } from '../lib/gateway.ts';

interface ProviderInfo {
  id: LlmProviderId;
  label: string;
  kind: 'public' | 'private';
  defaultModel: string;
  defaultEmbedding: string | null;
  supportsEmbedding: boolean;
  configured: boolean;
  keySource: 'supabase' | 'env' | 'none' | 'keyless' | null;
  baseUrl: string | null;
  secretEnv: string | null;
}

interface ModelInfo {
  id: string;
  kind: 'chat' | 'embedding';
  label?: string;
}

/**
 * Firm-wide LLM governance. The toggles are the ABSOLUTE gate — a provider that is off
 * is never invoked (control-plane router) and its key is cleared from the engine. Keys
 * live encrypted in Supabase (entered here, never in .env). For each enabled provider
 * the panel discovers the live model list and lets you pick a primary + backup; with
 * two or more models the router can load-balance across them.
 */
export function LlmSettingsPanel() {
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const role = memberships.find((m) => m.org_id === activeOrgId)?.role ?? '';
  const canEdit = ['owner', 'admin', 'lead'].includes(role);

  const providersQ = useQuery({
    queryKey: ['llm-providers', activeOrgId],
    queryFn: () => gateway.get<{ providers: ProviderInfo[] }>(`/api/llm/providers?orgId=${activeOrgId}`),
    enabled: !!activeOrgId,
  });
  const settingsQ = useQuery({
    queryKey: ['llm-settings', activeOrgId],
    queryFn: () => gateway.get<{ orgDefault: LlmSettings }>(`/api/llm/settings?orgId=${activeOrgId}`),
    enabled: !!activeOrgId,
  });

  const [draft, setDraft] = useState<LlmSettings | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [keyEditor, setKeyEditor] = useState<LlmProviderId | null>(null);

  useEffect(() => {
    if (settingsQ.data?.orgDefault && !draft) setDraft(settingsQ.data.orgDefault);
  }, [settingsQ.data, draft]);

  if (!draft) return <div style={{ color: 'var(--muted)', fontSize: 13 }}>Loading LLM settings…</div>;

  const providers = providersQ.data?.providers ?? [];
  const enabledSet = new Set<LlmProviderId>(draft.enabledProviders ?? ALL_PROVIDER_IDS);
  const pool = buildRoutePool(draft);

  function patch(next: Partial<LlmSettings>) {
    setSaved(false);
    setDraft((d) => (d ? { ...d, ...next } : d));
  }

  function setProviderModel(id: LlmProviderId, cfg: Partial<ProviderModelConfig>) {
    if (!draft) return;
    const prev = draft.providerModels?.[id] ?? { primaryModel: PROVIDERS[id].defaultModel };
    const merged: ProviderModelConfig = { ...prev, ...cfg };
    const providerModels = { ...(draft.providerModels ?? {}), [id]: merged };
    // Keep the active provider's top-level model in sync (engine dispatch + validate).
    const next: Partial<LlmSettings> =
      id === draft.provider && cfg.primaryModel ? { providerModels, model: cfg.primaryModel } : { providerModels };
    patch(next);
  }

  function selectProvider(id: LlmProviderId) {
    if (!enabledSet.has(id)) return;
    const def = PROVIDERS[id];
    setValidation(null);
    const chosen = draft?.providerModels?.[id]?.primaryModel ?? def.defaultModel;
    patch({
      provider: id,
      model: chosen,
      embeddingModel: draft?.providerModels?.[id]?.embeddingModel ?? def.defaultEmbedding ?? null,
      mode: def.kind,
      baseUrl: providers.find((p) => p.id === id)?.baseUrl ?? def.defaultBaseUrl ?? null,
    });
  }

  function toggleProvider(id: LlmProviderId, on: boolean) {
    if (!draft) return;
    const next = new Set(enabledSet);
    if (on) next.add(id);
    else next.delete(id);
    if (next.size === 0) return; // keep at least one provider enabled
    let nextDraft: Partial<LlmSettings> = { enabledProviders: [...next] };
    if (!next.has(draft.provider)) {
      const fallback = ALL_PROVIDER_IDS.find((p) => next.has(p))!;
      const def = PROVIDERS[fallback];
      setValidation(null);
      nextDraft = {
        ...nextDraft,
        provider: fallback,
        model: draft.providerModels?.[fallback]?.primaryModel ?? def.defaultModel,
        embeddingModel: def.defaultEmbedding ?? null,
        mode: def.kind,
        baseUrl: def.defaultBaseUrl ?? null,
      };
    }
    patch(nextDraft);
  }

  async function test() {
    if (!draft) return;
    setTesting(true);
    setValidation(null);
    setErr(null);
    try {
      setValidation(
        await gateway.post<ValidationResult>('/api/llm/validate', { settings: draft, orgId: activeOrgId }),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setErr(null);
    setSaved(false);
    try {
      await gateway.put('/api/llm/settings', { orgId: activeOrgId, settings: draft });
      setSaved(true);
      qc.invalidateQueries({ queryKey: ['llm-settings', activeOrgId] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rc-stat" style={{ display: 'grid', gap: 16 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>Providers &amp; Router</h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5 }}>
          Toggles decide exactly which providers may be used — a provider that is off is never called and
          its key is cleared from the engine. Keys are stored encrypted in Supabase (never in files). Pick a
          primary and backup model per provider; with two or more models the router load-balances across them.
        </p>
      </div>

      {/* Providers */}
      <div style={{ display: 'grid', gap: 10 }}>
        {providers.map((p) => {
          const isEnabled = enabledSet.has(p.id);
          const isActive = draft.provider === p.id;
          return (
            <div
              key={p.id}
              style={{
                display: 'grid',
                gap: 10,
                padding: '12px 14px',
                border: `1.5px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                borderRadius: 10,
                background: isActive ? 'var(--accent-wash)' : 'var(--surface)',
                opacity: isEnabled ? 1 : 0.6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="radio"
                  name="llm-provider"
                  aria-label={`Use ${p.label} as the primary model`}
                  checked={isActive}
                  disabled={!canEdit || !isEnabled}
                  onChange={() => selectProvider(p.id)}
                  style={{ cursor: canEdit && isEnabled ? 'pointer' : 'not-allowed' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', gap: 8, alignItems: 'center' }}>
                    {p.label}
                    <StatusPill tone={p.kind === 'private' ? 'success' : 'accent'} dot={false}>
                      {p.kind}
                    </StatusPill>
                    {isActive && (
                      <StatusPill tone="accent" dot={false}>
                        primary
                      </StatusPill>
                    )}
                  </div>
                  <KeyStatusLine p={p} />
                </div>
                <Button size="sm" type="button" disabled={!canEdit} onClick={() => setKeyEditor(keyEditor === p.id ? null : p.id)}>
                  {keyEditor === p.id ? 'Close' : p.configured && p.keySource !== 'none' ? 'Change key / URL' : 'Add key / URL'}
                </Button>
                <Toggle on={isEnabled} disabled={!canEdit} label={`Enable ${p.label}`} onChange={(on) => toggleProvider(p.id, on)} />
              </div>

              {keyEditor === p.id && (
                <KeyEditor
                  provider={p}
                  orgId={activeOrgId!}
                  onDone={() => {
                    setKeyEditor(null);
                    qc.invalidateQueries({ queryKey: ['llm-providers', activeOrgId] });
                    qc.invalidateQueries({ queryKey: ['llm-keys', activeOrgId] });
                    qc.invalidateQueries({ queryKey: ['llm-models', activeOrgId, p.id] });
                  }}
                />
              )}

              {isEnabled && (
                <ModelPicker
                  provider={p}
                  orgId={activeOrgId!}
                  canEdit={canEdit}
                  config={draft.providerModels?.[p.id]}
                  onChange={(cfg) => setProviderModel(p.id, cfg)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Routing strategy — matters once the pool has two or more models */}
      <RoutingStrategyControl
        strategy={draft.routingStrategy ?? 'failover'}
        poolSize={pool.length}
        canEdit={canEdit}
        onChange={(routingStrategy) => patch({ routingStrategy })}
      />

      {/* Effective pool preview */}
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Active router pool ({pool.length}):</div>
        <div style={{ fontFamily: 'var(--mono)', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {pool.length === 0 ? (
            <span>no enabled providers</span>
          ) : (
            pool.map((t, i) => (
              <span key={`${t.provider}-${t.model}-${i}`} style={{ padding: '2px 7px', border: '1px solid var(--border)', borderRadius: 6 }}>
                {i + 1}. {t.provider}:{t.model}
                {t.isBackup ? ' (backup)' : ''}
              </span>
            ))
          )}
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="sm" type="button" onClick={test} disabled={testing}>
          {testing ? 'Testing…' : 'Test primary'}
        </Button>
        <Button variant="primary" size="sm" type="button" onClick={save} disabled={!canEdit || saving}>
          {saving ? 'Saving…' : 'Save configuration'}
        </Button>
        {validation && (
          <StatusPill tone={validation.ok ? 'success' : 'danger'}>
            {validation.ok ? `connected ${validation.latencyMs ?? ''}ms` : `failed: ${validation.error}`}
          </StatusPill>
        )}
        {saved && <StatusPill tone="success">saved</StatusPill>}
      </div>
      {validation?.detail && (
        <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{validation.detail}</div>
      )}
      {err && <div className="auth-err">{err}</div>}
      {!canEdit && (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
          Your role ({role || 'none'}) is read-only for firm settings. Owners, admins, and leads can edit.
        </div>
      )}
    </div>
  );
}

function KeyStatusLine({ p }: { p: ProviderInfo }) {
  const label =
    p.keySource === 'supabase'
      ? 'key stored in Supabase (encrypted)'
      : p.keySource === 'env'
        ? `key from environment (${p.secretEnv}) — add it here to store in Supabase`
        : p.keySource === 'keyless'
          ? `keyless local endpoint${p.baseUrl ? ` — ${p.baseUrl}` : ''}`
          : 'no key configured';
  return (
    <div style={{ fontSize: 11.5, color: 'var(--muted)', fontFamily: 'var(--mono)', marginTop: 2 }}>
      {p.configured ? label : `not configured — ${label}`}
    </div>
  );
}

/** Inline form to set/replace a provider's API key + base URL (encrypted server-side). */
function KeyEditor({
  provider,
  orgId,
  onDone,
}: {
  provider: ProviderInfo;
  orgId: string;
  onDone: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsKey = provider.secretEnv != null; // keyless local providers only need a URL
  const isPrivate = provider.kind === 'private'; // only private/local endpoints expose a Base URL

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await gateway.put('/api/llm/keys', {
        orgId,
        provider: provider.id,
        // undefined = keep existing key; only send when the user typed one.
        apiKey: apiKey.trim() ? apiKey.trim() : undefined,
        // Base URL only applies to private/local endpoints; cloud providers use their default.
        baseUrl: isPrivate ? (baseUrl.trim() ? baseUrl.trim() : null) : null,
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function clearKey() {
    setBusy(true);
    setError(null);
    try {
      await gateway.del(`/api/llm/keys/${provider.id}?orgId=${orgId}`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        display: 'grid',
        gap: 8,
        padding: 12,
        border: '1px dashed var(--border)',
        borderRadius: 8,
        background: 'var(--surface)',
      }}
    >
      {needsKey && (
        <Field label={`API key${provider.keySource === 'supabase' ? ' (leave blank to keep current)' : ''}`}>
          <input
            className="orgswitch"
            type="password"
            autoComplete="off"
            style={{ fontFamily: 'var(--mono)' }}
            value={apiKey}
            placeholder={provider.keySource === 'supabase' ? '•••••••• stored' : `${provider.secretEnv}`}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
      )}
      {/* Base URL only for private/local endpoints — cloud providers use their default. */}
      {isPrivate && (
        <Field label="Base URL (private/local endpoint)">
          <input
            className="orgswitch"
            style={{ fontFamily: 'var(--mono)' }}
            value={baseUrl}
            placeholder={PROVIDERS[provider.id].defaultBaseUrl ?? 'http://…'}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </Field>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Button variant="primary" size="sm" type="button" onClick={submit} disabled={busy}>
          {busy ? 'Saving…' : 'Save to Supabase'}
        </Button>
        {provider.keySource === 'supabase' && (
          <Button size="sm" type="button" onClick={clearKey} disabled={busy}>
            Remove stored key
          </Button>
        )}
      </div>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
        Stored AES-256-GCM encrypted; the plaintext is never returned to the browser. Saving triggers an engine
        re-sync so PentAGI picks up the change.
      </div>
      {error && <div className="auth-err">{error}</div>}
    </div>
  );
}

/** Per-provider live model discovery → primary + backup + embedding selectors. */
function ModelPicker({
  provider,
  orgId,
  canEdit,
  config,
  onChange,
}: {
  provider: ProviderInfo;
  orgId: string;
  canEdit: boolean;
  config: ProviderModelConfig | undefined;
  onChange: (cfg: Partial<ProviderModelConfig>) => void;
}) {
  const modelsQ = useQuery({
    queryKey: ['llm-models', orgId, provider.id],
    queryFn: () =>
      gateway.get<{ ok: boolean; models: ModelInfo[]; error?: string }>(
        `/api/llm/models?orgId=${orgId}&provider=${provider.id}`,
      ),
    enabled: !!orgId && provider.configured,
    staleTime: 60_000,
  });

  const all = modelsQ.data?.models ?? [];
  const chat = all.filter((m) => m.kind === 'chat');
  const embed = all.filter((m) => m.kind === 'embedding');
  const primary = config?.primaryModel ?? provider.defaultModel;
  const backup = config?.backupModel ?? '';

  return (
    <div style={{ display: 'grid', gap: 8, paddingLeft: 26 }}>
      {!provider.configured ? (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Add a key to discover this provider's models.</div>
      ) : modelsQ.isLoading ? (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Discovering models…</div>
      ) : modelsQ.data && !modelsQ.data.ok ? (
        <div style={{ fontSize: 12, color: 'var(--danger, #b00)' }}>
          Could not list models: {modelsQ.data.error}. You can still type a model id below.
        </div>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <ModelSelect
          label="Primary model"
          value={primary}
          options={chat.length ? chat.map((m) => m.id) : [provider.defaultModel]}
          disabled={!canEdit}
          onChange={(v) => onChange({ primaryModel: v })}
        />
        <ModelSelect
          label="Backup model (optional)"
          value={backup}
          allowNone
          options={chat.map((m) => m.id)}
          disabled={!canEdit}
          onChange={(v) => onChange({ backupModel: v || null })}
        />
      </div>
      {provider.supportsEmbedding && (
        <ModelSelect
          label="Embedding model (optional)"
          value={config?.embeddingModel ?? provider.defaultEmbedding ?? ''}
          allowNone
          options={(embed.length ? embed : all).map((m) => m.id)}
          disabled={!canEdit}
          onChange={(v) => onChange({ embeddingModel: v || null })}
        />
      )}
    </div>
  );
}

/**
 * A model selector that prefers the discovered list but always allows a manual id
 * (self-hosted models the /v1/models call may not enumerate). Renders a native select
 * plus a "type a model id" escape hatch.
 */
function ModelSelect({
  label,
  value,
  options,
  allowNone,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  allowNone?: boolean;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  const [manual, setManual] = useState(false);
  const known = options.includes(value);
  // Default to the discovered-list select; the select pins an unknown current value as
  // its own option, so manual entry is an explicit opt-in via the "Type" button.
  const useManual = manual;

  return (
    <Field label={label}>
      {useManual ? (
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="orgswitch"
            style={{ fontFamily: 'var(--mono)', flex: 1 }}
            value={value}
            disabled={disabled}
            placeholder="model id"
            onChange={(e) => onChange(e.target.value)}
          />
          {options.length > 0 && (
            <Button size="sm" type="button" onClick={() => setManual(false)}>
              List
            </Button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 6 }}>
          <select
            className="orgswitch"
            style={{ fontFamily: 'var(--mono)', flex: 1 }}
            value={known ? value : ''}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
          >
            {allowNone && <option value="">— none —</option>}
            {!known && value && <option value={value}>{value}</option>}
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <Button size="sm" type="button" disabled={disabled} onClick={() => setManual(true)}>
            Type
          </Button>
        </div>
      )}
    </Field>
  );
}

function RoutingStrategyControl({
  strategy,
  poolSize,
  canEdit,
  onChange,
}: {
  strategy: RoutingStrategy;
  poolSize: number;
  canEdit: boolean;
  onChange: (s: RoutingStrategy) => void;
}) {
  const multi = poolSize >= 2;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>Routing strategy</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['failover', 'balanced'] as RoutingStrategy[]).map((s) => (
          <button
            key={s}
            type="button"
            disabled={!canEdit}
            onClick={() => onChange(s)}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: `1.5px solid ${strategy === s ? 'var(--accent)' : 'var(--border)'}`,
              background: strategy === s ? 'var(--accent-wash)' : 'var(--surface)',
              cursor: canEdit ? 'pointer' : 'not-allowed',
              textAlign: 'left',
              fontSize: 12.5,
              maxWidth: 280,
            }}
          >
            <div style={{ fontWeight: 600 }}>{s === 'failover' ? 'Failover' : 'Balanced (load-balance)'}</div>
            <div style={{ color: 'var(--muted)', marginTop: 2 }}>
              {s === 'failover'
                ? 'Always the primary; fall back to backups only on error.'
                : 'Distribute independent tasks across the pool; return each result as it completes.'}
            </div>
          </button>
        ))}
      </div>
      {!multi && (
        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
          Add a backup model or enable a second provider to activate load balancing.
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
      {label}
      {children}
    </label>
  );
}

/** Accessible on/off switch (keyboard operable, visible focus, theme tokens). */
function Toggle({
  on,
  disabled,
  label,
  onChange,
}: {
  on: boolean;
  disabled?: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={{
        flexShrink: 0,
        width: 40,
        height: 22,
        borderRadius: 999,
        border: '1.5px solid var(--border)',
        background: on ? 'var(--accent)' : 'var(--surface)',
        position: 'relative',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        transition: 'background 120ms ease',
        padding: 0,
      }}
    >
      <span
        aria-hidden
        style={{
          position: 'absolute',
          top: 2,
          left: on ? 20 : 2,
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: on ? 'var(--surface)' : 'var(--muted)',
          transition: 'left 120ms ease',
        }}
      />
    </button>
  );
}
