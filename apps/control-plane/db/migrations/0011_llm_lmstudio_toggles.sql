-- ============================================================================
-- 0011_llm_lmstudio_toggles — add LM Studio provider + per-provider enable
-- toggles to the LLM governance layer.
--   1. Widen the provider check to allow 'lmstudio' (local, OpenAI-compatible).
--   2. Add enabled_providers[]: the firm allowlist of selectable providers.
--      NULL = all providers enabled (backwards-compatible for existing rows).
-- ============================================================================
set local check_function_bodies = off;

alter table public.llm_settings
  drop constraint if exists llm_settings_provider_check;

alter table public.llm_settings
  add constraint llm_settings_provider_check
  check (provider in ('anthropic','openai','ollama','lmstudio'));

alter table public.llm_settings
  add column if not exists enabled_providers text[];

comment on column public.llm_settings.enabled_providers is
  'Firm allowlist of selectable providers (UI on/off toggles). NULL = all enabled.';
