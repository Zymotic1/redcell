-- ============================================================================
-- 0014_run_status_stopped_paused — add the missing run_status enum values.
-- The stop/pause/detach code paths set status 'stopped' and 'paused', but those values were never
-- added to the run_status enum — so every such UPDATE silently failed and the run stayed 'running'
-- forever (the "stuck running / won't terminate" bug). Add them so pause/stop actually terminalize.
-- ADD VALUE cannot run inside a transaction block; each stands alone and is idempotent.
-- ============================================================================
alter type run_status add value if not exists 'stopped';
alter type run_status add value if not exists 'paused';
