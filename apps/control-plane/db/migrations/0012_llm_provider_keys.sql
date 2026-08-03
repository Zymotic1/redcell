-- ============================================================================
-- 0012_llm_provider_keys — move LLM provider API keys into Supabase (encrypted)
-- and give the router per-provider model selection + a routing strategy.
--
--   1. llm_provider_keys: the encrypted key + base URL per (org, provider). This is
--      a TRUST table — service_role only, exactly like `credentials` (0009). The key
--      is AES-256-GCM ciphertext (control-plane secrets/vault.ts); plaintext never
--      touches the DB or the browser. The web reaches it only through the gateway,
--      which masks the value on read.
--   2. llm_settings.provider_models: per-provider {primaryModel, backupModel,
--      embeddingModel} chosen from the provider's live model list. Powers the LLM
--      router's primary/backup pool.
--   3. llm_settings.routing_strategy: how the router uses a multi-model pool —
--      'failover' (primary, fall back on error) or 'balanced' (distribute tasks
--      across the pool, return as they complete). NULL/absent => 'failover'.
-- ============================================================================
set local check_function_bodies = off;

-- ── 1. Encrypted provider keys (service_role only) ──────────────────────────
create table if not exists public.llm_provider_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  provider     text not null check (provider in ('anthropic','openai','ollama','lmstudio')),
  api_key_enc  text,                       -- AES-256-GCM ciphertext (iv:tag:data); never plaintext
  base_url     text,                       -- non-secret; custom/self-hosted endpoint
  updated_by   uuid,                       -- auth.users id of the last editor (audit)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (org_id, provider)
);

create index if not exists llm_provider_keys_org_idx on public.llm_provider_keys(org_id);

alter table public.llm_provider_keys enable row level security;
-- No policies for `authenticated`: the encrypted key must never be reachable from the
-- browser. All access is via the gateway (service_role), which masks it on read.
grant select, insert, update, delete on public.llm_provider_keys to service_role;

drop trigger if exists llm_provider_keys_touch on public.llm_provider_keys;
create trigger llm_provider_keys_touch before update on public.llm_provider_keys
  for each row execute function public.touch_updated_at();

-- ── 2 + 3. Per-provider model selection + routing strategy on llm_settings ──
alter table public.llm_settings
  add column if not exists provider_models jsonb not null default '{}'::jsonb;

comment on column public.llm_settings.provider_models is
  'Per-provider model choice: { "<provider>": { "primaryModel", "backupModel", "embeddingModel" } }. Chosen from the provider live model list.';

alter table public.llm_settings
  add column if not exists routing_strategy text not null default 'failover'
  check (routing_strategy in ('failover','balanced'));

comment on column public.llm_settings.routing_strategy is
  'How the router uses a multi-model pool: failover (primary then backups) or balanced (distribute + return as complete).';
