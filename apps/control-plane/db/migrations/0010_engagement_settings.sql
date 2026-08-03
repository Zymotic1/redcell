-- ============================================================================
-- 0010_engagement_settings — per-engagement overrides (the Engagement Settings tab,
-- InheritableSetting pattern). Each engagement may override firm defaults (autonomy,
-- LLM budget, enabled tools); NULL/absent keys inherit the firm default. Engagements
-- are user-managed (owner/admin/lead write under RLS), so the web writes this directly.
-- LLM model overrides continue to live in llm_settings (engagement_id row).
-- ============================================================================
set local check_function_bodies = off;

alter table public.engagements
  add column if not exists settings jsonb not null default '{}'::jsonb;
