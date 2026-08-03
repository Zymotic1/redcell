-- ============================================================================
-- 0008_org_settings — firm-wide configuration bag for the Global Settings panels
-- (Phase B): enabled engines + routing preference (Agent Engines), autonomy level +
-- HITL checkpoint policy (Autonomy & HITL), and branding/white-label. One jsonb row per
-- org keeps the schema stable as panels evolve. Members read; only the control plane
-- (service_role, gateway-gated to owner/admin) writes.
-- ============================================================================
set local check_function_bodies = off;

create table if not exists public.org_settings (
  org_id     uuid primary key references public.organizations(id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.org_settings enable row level security;

do $$ begin
  create policy org_settings_read on public.org_settings
    for select using (org_id in (select public.user_org_ids()));
exception when duplicate_object then null; end $$;

-- No INSERT/UPDATE/DELETE policy for `authenticated`: writes go through the control
-- plane (service_role bypasses RLS) so they are role-gated + audited in one place.

drop trigger if exists org_settings_touch on public.org_settings;
create trigger org_settings_touch before update on public.org_settings
  for each row execute function public.touch_updated_at();
