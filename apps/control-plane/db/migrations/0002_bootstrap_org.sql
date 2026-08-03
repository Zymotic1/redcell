-- ============================================================================
-- 0002_bootstrap_org — tenant self-provisioning.
-- A signed-up user has no org yet (organizations has no INSERT policy for
-- authenticated, by design). This SECURITY DEFINER RPC lets the authenticated
-- caller create a new firm and become its owner, atomically + audited.
-- ============================================================================
set local check_function_bodies = off;

create or replace function public.bootstrap_org(org_name text, org_slug text default null)
  returns uuid
  language plpgsql
  security definer
  set search_path = public
as $$
declare
  uid uuid := auth.uid();
  new_id uuid;
  final_slug text;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if org_name is null or length(btrim(org_name)) = 0 then
    raise exception 'org_name required' using errcode = '22023';
  end if;

  -- Derive a URL-safe slug; ensure uniqueness with a short suffix on collision.
  final_slug := coalesce(nullif(btrim(org_slug), ''), lower(regexp_replace(org_name, '[^a-zA-Z0-9]+', '-', 'g')));
  final_slug := btrim(final_slug, '-');
  if exists (select 1 from organizations where slug = final_slug) then
    final_slug := final_slug || '-' || substr(gen_random_uuid()::text, 1, 6);
  end if;

  insert into organizations(name, slug) values (btrim(org_name), final_slug)
    returning id into new_id;

  insert into memberships(org_id, user_id, role) values (new_id, uid, 'owner');

  insert into audit_events(org_id, actor, action, decision, subject, meta)
    values (new_id, uid::text, 'org.bootstrap', 'allowed', final_slug,
            jsonb_build_object('name', btrim(org_name)));

  return new_id;
end $$;

revoke all on function public.bootstrap_org(text, text) from public, anon;
grant execute on function public.bootstrap_org(text, text) to authenticated;

comment on function public.bootstrap_org(text, text) is
  'Create a new firm (org) and make the caller its owner. Tenant onboarding entrypoint.';
