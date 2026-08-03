-- ============================================================================
-- RedCell — 0001_core_domain
-- The domain contract (root CLAUDE.md mental model) + multi-tenancy via RLS.
--
-- Tenancy model:
--   * Every tenant row carries org_id.
--   * A user's org membership lives in `memberships`.
--   * RLS restricts every tenant table to rows whose org_id the caller belongs
--     to. `service_role` (control-plane backend) has BYPASSRLS and injects org
--     context itself; `authenticated` (web-direct via PostgREST) is filtered.
--   * No global data path bypasses tenancy.  There is no "chat/conversation".
-- ============================================================================

-- Defer function-body validation: user_org_ids() references memberships, which
-- is created later in this same transaction. (Runner wraps the file in BEGIN.)
set local check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- Enums (domain vocabulary — the exact nouns/states used in UI, DB, and API)
-- ---------------------------------------------------------------------------
do $$ begin
  create type membership_role as enum
    ('owner','admin','lead','operator','analyst','client_stakeholder');
exception when duplicate_object then null; end $$;

do $$ begin
  create type engagement_status as enum
    ('draft','scoping','authorized','active','paused','completed','archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type authorization_status as enum
    ('draft','awaiting','authorized','expired','revoked');
exception when duplicate_object then null; end $$;

do $$ begin
  create type scope_kind as enum ('cidr','domain','url','host');
exception when duplicate_object then null; end $$;

do $$ begin
  create type run_status as enum
    ('queued','running','awaiting_approval','paused','completed','failed','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type action_class as enum ('recon','scan','exploit','cred','postex');
exception when duplicate_object then null; end $$;

do $$ begin
  create type severity as enum ('critical','high','medium','low','info');
exception when duplicate_object then null; end $$;

do $$ begin
  create type finding_status as enum
    ('open','triaged','confirmed','remediating','fixed','accepted_risk','false_positive');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_audience as enum ('executive','technical','compliance','client');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_status as enum ('draft','in_review','published');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Membership lookup — SECURITY DEFINER so RLS policies can call it without
-- recursing into the RLS of `memberships` itself. Reads Supabase's auth.uid().
-- ---------------------------------------------------------------------------
create or replace function public.user_org_ids()
  returns setof uuid
  language sql
  stable
  security definer
  set search_path = public
as $$
  select m.org_id from public.memberships m where m.user_id = auth.uid();
$$;

comment on function public.user_org_ids() is
  'Org ids the current JWT user belongs to. Used by every tenant RLS policy.';

-- Reusable trigger to maintain updated_at.
create or replace function public.touch_updated_at()
  returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Organizations (tenant root = the pentest firm)
-- ---------------------------------------------------------------------------
create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text unique not null,
  brand       jsonb not null default '{}'::jsonb,  -- white-label overrides
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Memberships (user ↔ org, carries RBAC role). user_id maps to auth.users.id.
create table if not exists public.memberships (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null,
  role        membership_role not null default 'analyst',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, user_id)
);
create index if not exists memberships_user_idx on public.memberships(user_id);

-- ---------------------------------------------------------------------------
-- Clients (a company the firm tests for)
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text not null,
  industry    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists clients_org_idx on public.clients(org_id);

-- ---------------------------------------------------------------------------
-- Compliance profiles (versioned data, not code) — firm library
-- ---------------------------------------------------------------------------
create table if not exists public.compliance_profiles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  key         text not null,               -- e.g. pci-dss, hipaa, nist-800-115
  name        text not null,
  version     integer not null default 1,
  data        jsonb not null default '{}'::jsonb,  -- allowed_tool_classes, required_hitl_actions, ...
  is_approved boolean not null default false,      -- custom profiles need human review
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, key, version)
);
create index if not exists compliance_org_idx on public.compliance_profiles(org_id);

-- ---------------------------------------------------------------------------
-- Engagements (the "project" the user organizes around)
-- ---------------------------------------------------------------------------
create table if not exists public.engagements (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  client_id     uuid not null references public.clients(id) on delete restrict,
  name          text not null,
  code          text,                       -- human ref e.g. ENG-2026-014
  status        engagement_status not null default 'draft',
  profile_id    uuid references public.compliance_profiles(id) on delete set null,
  starts_on     date,
  ends_on       date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists engagements_org_idx on public.engagements(org_id);
create index if not exists engagements_client_idx on public.engagements(client_id);

-- Scope targets (in/out-of-scope entries; egress allowlist is derived from these)
create table if not exists public.scope_targets (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  kind          scope_kind not null,
  value         text not null,              -- 10.0.0.0/24, example.com, https://app.example.com
  in_scope      boolean not null default true,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists scope_targets_eng_idx on public.scope_targets(engagement_id);

-- Authorizations (signed RoE gate — a Run cannot dispatch without a valid one)
create table if not exists public.authorizations (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  status        authorization_status not null default 'draft',
  approver_name text,
  approver_email text,
  evidence_url  text,                       -- link to signed RoE document
  signature     text,                       -- signature / attestation hash
  valid_from    timestamptz,
  valid_to      timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists authorizations_eng_idx on public.authorizations(engagement_id);

-- ---------------------------------------------------------------------------
-- Runs (agentic sessions against the scope; ref to the engine flow)
-- ---------------------------------------------------------------------------
create table if not exists public.runs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  objective     text not null,
  status        run_status not null default 'queued',
  engine_ref    text,                       -- PentAGI flow id
  autonomy      integer not null default 1, -- autonomy level (0=manual .. n)
  token_budget  bigint,                     -- per-run LLM token ceiling
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists runs_eng_idx on public.runs(engagement_id);

-- Findings (normalized vulnerabilities with evidence)
create table if not exists public.findings (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  run_id        uuid references public.runs(id) on delete set null,
  title         text not null,
  severity      severity not null default 'info',
  status        finding_status not null default 'open',
  target        text,                       -- affected host/url
  cve           text,
  evidence      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists findings_eng_idx on public.findings(engagement_id);
create index if not exists findings_sev_idx on public.findings(severity);

-- Reports (branded, compliance-shaped deliverable)
create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  audience      report_audience not null default 'technical',
  status        report_status not null default 'draft',
  title         text,
  content       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists reports_eng_idx on public.reports(engagement_id);

-- Connections (RedCell connectors / cloud IAM grants)
create table if not exists public.connections (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid references public.engagements(id) on delete cascade,
  kind          text not null,              -- connector | aws | azure | gcp
  name          text not null,
  config        jsonb not null default '{}'::jsonb,  -- non-secret metadata only
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists connections_org_idx on public.connections(org_id);

-- Audit events (immutable trail — every allow/block/gate decision)
create table if not exists public.audit_events (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid references public.engagements(id) on delete set null,
  actor         text,                       -- user id / 'system' / 'engine'
  action        text not null,              -- e.g. authorization.grant, scope.block
  decision      text,                       -- allowed | blocked | gated
  subject       text,                       -- target/resource acted on
  meta          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists audit_org_idx on public.audit_events(org_id);
create index if not exists audit_eng_idx on public.audit_events(engagement_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'organizations','memberships','clients','compliance_profiles','engagements',
    'scope_targets','authorizations','runs','findings','reports','connections'
  ] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s;', t);
    execute format(
      'create trigger touch_%1$s before update on public.%1$s
         for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Row-Level Security — enable + tenant policy on every tenant table.
-- audit_events: readable within tenant, but append-only (no update/delete).
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'organizations','memberships','clients','compliance_profiles','engagements',
    'scope_targets','authorizations','runs','findings','reports','connections','audit_events'
  ] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
  end loop;
end $$;

-- organizations: a member can see/patch their own org (membership implies belonging)
drop policy if exists org_tenant_select on public.organizations;
create policy org_tenant_select on public.organizations for select to authenticated
  using (id in (select public.user_org_ids()));
drop policy if exists org_tenant_mutate on public.organizations;
create policy org_tenant_mutate on public.organizations for update to authenticated
  using (id in (select public.user_org_ids()))
  with check (id in (select public.user_org_ids()));

-- memberships: a user sees memberships of orgs they belong to
drop policy if exists mem_tenant_all on public.memberships;
create policy mem_tenant_all on public.memberships for all to authenticated
  using (org_id in (select public.user_org_ids()))
  with check (org_id in (select public.user_org_ids()));

-- Generic org_id-scoped policy for the remaining tenant tables.
do $$
declare t text;
begin
  foreach t in array array[
    'clients','compliance_profiles','engagements','scope_targets','authorizations',
    'runs','findings','reports','connections'
  ] loop
    execute format('drop policy if exists tenant_all on public.%I;', t);
    execute format(
      'create policy tenant_all on public.%I for all to authenticated
         using (org_id in (select public.user_org_ids()))
         with check (org_id in (select public.user_org_ids()));', t);
  end loop;
end $$;

-- audit_events: tenant-scoped read + insert only (immutable — no update/delete policy)
drop policy if exists audit_tenant_select on public.audit_events;
create policy audit_tenant_select on public.audit_events for select to authenticated
  using (org_id in (select public.user_org_ids()));
drop policy if exists audit_tenant_insert on public.audit_events;
create policy audit_tenant_insert on public.audit_events for insert to authenticated
  with check (org_id in (select public.user_org_ids()));
