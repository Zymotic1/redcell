-- ============================================================================
-- 0004_llm_settings — tenant LLM configuration (governance layer).
-- Stores only the NON-SECRET choice: which provider/model, public vs private,
-- and (for private/self-hosted) a base URL. API keys never live here — the server
-- resolves them from the secret manager (env for dev). One firm-default row per org
-- (engagement_id null) plus optional per-engagement overrides (InheritableSetting).
-- ============================================================================
set local check_function_bodies = off;

create table if not exists public.llm_settings (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  engagement_id   uuid references public.engagements(id) on delete cascade,
  provider        text not null check (provider in ('anthropic','openai','ollama')),
  model           text not null,
  embedding_model text,
  mode            text not null default 'public' check (mode in ('public','private')),
  base_url        text,                              -- non-secret; for private endpoints
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- One firm default per org; one override per engagement.
create unique index if not exists llm_settings_org_default_uidx
  on public.llm_settings(org_id) where engagement_id is null;
create unique index if not exists llm_settings_engagement_uidx
  on public.llm_settings(engagement_id) where engagement_id is not null;
create index if not exists llm_settings_org_idx on public.llm_settings(org_id);

drop trigger if exists touch_llm_settings on public.llm_settings;
create trigger touch_llm_settings before update on public.llm_settings
  for each row execute function public.touch_updated_at();

alter table public.llm_settings enable row level security;
grant select, insert, update, delete on public.llm_settings to authenticated;
grant select, insert, update, delete on public.llm_settings to service_role;

drop policy if exists llm_settings_tenant_all on public.llm_settings;
create policy llm_settings_tenant_all on public.llm_settings for all to authenticated
  using (org_id in (select public.user_org_ids()))
  with check (org_id in (select public.user_org_ids()));
