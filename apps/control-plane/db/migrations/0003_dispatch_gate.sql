-- ============================================================================
-- 0003_dispatch_gate — the trust gate, enforced at the data layer.
-- A Run cannot be inserted unless its engagement has BOTH:
--   (1) a valid, signed Authorization (status=authorized, signed, approver,
--       and now() within its validity window), and
--   (2) at least one in-scope target.
-- Mirrors apps/control-plane/src/policy (canDispatchRun). Enforcing here means
-- even a direct API/db insert that bypasses the UI is blocked. Out-of-scope
-- *egress* is additionally blocked at the sandbox network layer (infra/, M2).
-- ============================================================================
set local check_function_bodies = off;

create or replace function public.engagement_can_dispatch(eng uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
as $$
  select
    exists (
      select 1 from authorizations a
      where a.engagement_id = eng
        and a.status = 'authorized'
        and coalesce(btrim(a.signature), '') <> ''
        and coalesce(btrim(a.approver_name), '') <> ''
        and (a.valid_from is null or a.valid_from <= now())
        and (a.valid_to   is null or a.valid_to   >= now())
    )
    and exists (
      select 1 from scope_targets s
      where s.engagement_id = eng and s.in_scope = true
    );
$$;

comment on function public.engagement_can_dispatch(uuid) is
  'True iff the engagement has a valid signed authorization AND a defined in-scope target.';

create or replace function public.enforce_run_dispatch_gate()
  returns trigger
  language plpgsql
as $$
begin
  if not public.engagement_can_dispatch(new.engagement_id) then
    raise exception
      'run dispatch blocked: engagement % lacks a valid signed authorization or an in-scope target',
      new.engagement_id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists runs_dispatch_gate on public.runs;
create trigger runs_dispatch_gate
  before insert on public.runs
  for each row execute function public.enforce_run_dispatch_gate();
