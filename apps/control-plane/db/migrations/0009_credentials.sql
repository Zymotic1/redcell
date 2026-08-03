-- ============================================================================
-- 0009_credentials — vault for authenticated-scan credentials (Phase C2). Agents run
-- authenticated tests using these, but the plaintext secret is NEVER stored here and
-- NEVER returned to the browser: `secret_enc` holds an AES-256-GCM ciphertext (see
-- control-plane secrets/vault.ts) that only the control plane can decrypt, and only when
-- injecting into a governed run. This is a trust table — service_role only; the web
-- reaches it exclusively through the gateway (which masks the secret).
-- ============================================================================
set local check_function_bodies = off;

do $$ begin
  create type cred_scope as enum ('engagement', 'shared');
exception when duplicate_object then null; end $$;

create table if not exists public.credentials (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid references public.engagements(id) on delete cascade,
  name          text not null,
  method        text not null,           -- form / cookie / header / bearer / basic / ssh_key / api_key ...
  applies_to    text,                     -- target the credential is used against
  scope         cred_scope not null default 'engagement',
  username      text,                     -- identity (non-secret)
  secret_enc    text,                     -- AES-256-GCM ciphertext (iv:tag:data); never plaintext
  last_used_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.credentials enable row level security;
-- No policies for `authenticated`: the secret column must never be reachable from the
-- browser. All access is via the gateway (service_role), which masks the secret on read.

drop trigger if exists credentials_touch on public.credentials;
create trigger credentials_touch before update on public.credentials
  for each row execute function public.touch_updated_at();
