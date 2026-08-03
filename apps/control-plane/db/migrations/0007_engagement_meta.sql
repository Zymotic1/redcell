-- ============================================================================
-- 0007_engagement_meta — engagement classification + cadence for the New-Engagement
-- wizard (Phase A). `type` drives which agent engine/graph runs (prototype "Engine
-- routing"); `cadence` drives scheduling (one-off / scheduled / continuous); `lead`
-- names the engagement lead. All optional; existing rows keep NULL/defaults. These are
-- user-managed columns, so the existing engagements RLS (owner/admin/lead write) covers
-- them — no new policy needed.
-- ============================================================================
set local check_function_bodies = off;

do $$ begin
  create type engagement_cadence as enum ('one_off', 'scheduled', 'continuous');
exception when duplicate_object then null; end $$;

alter table public.engagements
  add column if not exists type    text,
  add column if not exists cadence engagement_cadence not null default 'one_off',
  add column if not exists lead    text;
