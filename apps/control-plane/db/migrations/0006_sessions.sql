-- ============================================================================
-- 0006_sessions — operator takeover Sessions layer (M4).
-- A Session is a bounded, governed interactive context against an in-scope,
-- authorized target, brokered to a C2 framework (Metasploit BSD / Sliver GPL
-- out-of-process / Mythic) or the bounded-local enumerator. Every operator command
-- is recorded with its governance decision + output. Trust/system tables: members
-- read (RLS); only the control-plane (service_role) writes.
-- ============================================================================
set local check_function_bodies = off;

do $$ begin
  create type session_status as enum ('active', 'closed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type session_control as enum ('manual', 'auto');
exception when duplicate_object then null; end $$;

do $$ begin
  create type command_status as enum ('blocked', 'pending_approval', 'executed', 'denied', 'failed');
exception when duplicate_object then null; end $$;

create table if not exists public.sessions (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  broker        text not null default 'local',   -- local | metasploit | sliver | mythic
  target        text not null,
  status        session_status not null default 'active',
  control_mode  session_control not null default 'manual',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists sessions_eng_idx on public.sessions(engagement_id);

create table if not exists public.session_commands (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  session_id    uuid not null references public.sessions(id) on delete cascade,
  command       text not null,
  module        text,
  action_class  text,
  decision      text,                            -- allowed | gated | blocked
  status        command_status not null default 'blocked',
  reason        text,
  output        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists session_commands_session_idx on public.session_commands(session_id);

drop trigger if exists touch_sessions on public.sessions;
create trigger touch_sessions before update on public.sessions
  for each row execute function public.touch_updated_at();
drop trigger if exists touch_session_commands on public.session_commands;
create trigger touch_session_commands before update on public.session_commands
  for each row execute function public.touch_updated_at();

-- RLS: members read; only service_role writes (trust/system tables).
do $$
declare t text;
begin
  foreach t in array array['sessions','session_commands'] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
    execute format('drop policy if exists %I on public.%I;', t || '_sel', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (org_id in (select public.user_org_ids()));',
      t || '_sel', t);
    -- No authenticated write policy ⇒ default-deny; the control plane (service_role) writes.
  end loop;
end $$;
