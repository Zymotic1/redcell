-- ============================================================================
-- 0005_rbac_policies — enforce RBAC at the DATA layer (defense in depth).
-- The generic tenant_all policy (0001) let ANY org member write every table via
-- direct PostgREST. This splits reads (all members) from writes:
--   * user-managed tables → owner/admin/lead may write
--   * trust/system tables (authorizations, runs, findings, reports) → NO
--     authenticated write; only the control-plane (service_role, BYPASSRLS) writes.
--   * memberships → owner/admin manage.
-- Enforcement is now path-independent: even a direct PostgREST call is bounded.
-- ============================================================================
set local check_function_bodies = off;

-- Does the caller hold one of `allowed` roles in the target org?
create or replace function public.user_has_min_role(target_org uuid, allowed membership_role[])
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = auth.uid() and m.role = any(allowed)
  );
$$;

comment on function public.user_has_min_role(uuid, membership_role[]) is
  'True if the current user holds one of the given roles in the target org (RBAC helper).';

-- ── User-managed tables: members read; owner/admin/lead write ────────────────
do $$
declare t text; lead membership_role[] := array['owner','admin','lead']::membership_role[];
begin
  -- llm_settings kept its own policy name in 0004; drop it explicitly.
  execute 'drop policy if exists llm_settings_tenant_all on public.llm_settings;';
  foreach t in array array[
    'clients','engagements','scope_targets','compliance_profiles','connections','llm_settings'
  ] loop
    execute format('drop policy if exists tenant_all on public.%I;', t);
    execute format('drop policy if exists %I on public.%I;', t || '_sel', t);
    execute format('drop policy if exists %I on public.%I;', t || '_ins', t);
    execute format('drop policy if exists %I on public.%I;', t || '_upd', t);
    execute format('drop policy if exists %I on public.%I;', t || '_del', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (org_id in (select public.user_org_ids()));',
      t || '_sel', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (org_id in (select public.user_org_ids()) and public.user_has_min_role(org_id, $q$%s$q$::membership_role[]));',
      t || '_ins', t, '{owner,admin,lead}');
    execute format(
      'create policy %I on public.%I for update to authenticated using (org_id in (select public.user_org_ids()) and public.user_has_min_role(org_id, $q$%s$q$::membership_role[])) with check (org_id in (select public.user_org_ids()) and public.user_has_min_role(org_id, $q$%s$q$::membership_role[]));',
      t || '_upd', t, '{owner,admin,lead}', '{owner,admin,lead}');
    execute format(
      'create policy %I on public.%I for delete to authenticated using (org_id in (select public.user_org_ids()) and public.user_has_min_role(org_id, $q$%s$q$::membership_role[]));',
      t || '_del', t, '{owner,admin,lead}');
  end loop;
end $$;

-- ── Trust/system tables: members read; only service_role writes ──────────────
do $$
declare t text;
begin
  foreach t in array array['authorizations','runs','findings','reports'] loop
    execute format('drop policy if exists tenant_all on public.%I;', t);
    execute format('drop policy if exists %I on public.%I;', t || '_sel', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (org_id in (select public.user_org_ids()));',
      t || '_sel', t);
    -- No authenticated insert/update/delete policy ⇒ default-deny for authenticated.
  end loop;
end $$;

-- ── memberships: members read; owner/admin manage ───────────────────────────
drop policy if exists mem_tenant_all on public.memberships;
drop policy if exists mem_select on public.memberships;
drop policy if exists mem_write_ins on public.memberships;
drop policy if exists mem_write_upd on public.memberships;
drop policy if exists mem_write_del on public.memberships;
create policy mem_select on public.memberships for select to authenticated
  using (org_id in (select public.user_org_ids()));
create policy mem_write_ins on public.memberships for insert to authenticated
  with check (org_id in (select public.user_org_ids())
    and public.user_has_min_role(org_id, array['owner','admin']::membership_role[]));
create policy mem_write_upd on public.memberships for update to authenticated
  using (org_id in (select public.user_org_ids())
    and public.user_has_min_role(org_id, array['owner','admin']::membership_role[]))
  with check (org_id in (select public.user_org_ids())
    and public.user_has_min_role(org_id, array['owner','admin']::membership_role[]));
create policy mem_write_del on public.memberships for delete to authenticated
  using (org_id in (select public.user_org_ids())
    and public.user_has_min_role(org_id, array['owner','admin']::membership_role[]));
