import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Playwright global teardown — the E2E flow logs in as a real user and creates real
 * rows (client, engagement, scope, authorization) in the live Supabase to exercise
 * the actual gateway/RLS round-trips. Left behind, those pollute the operator's real
 * org (this is exactly how "E2E Engagement <timestamp>" junk leaked into the portfolio).
 *
 * So after the suite runs we purge everything the test names with the `E2E ` prefix —
 * engagements, their children, clients, and any stray "E2E Firm" orgs — using the
 * service role (bypasses RLS). Production data (no `E2E ` prefix) is never touched.
 */
export default async function globalTeardown() {
  const envPath = fileURLToPath(new URL('../../../.env', import.meta.url));
  const env = Object.fromEntries(
    readFileSync(envPath, 'utf8')
      .split('\n')
      .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => {
        const i = l.indexOf('=');
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }),
  );
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    console.warn('[e2e teardown] no service key; skipping cleanup');
    return;
  }
  const svc = createClient(url, key, { auth: { persistSession: false } });

  // Engagements any test created → delete their children first (FK-safe), then them.
  // Matches the standard test prefixes so ad-hoc specs never leak into a real org.
  const { data: engs } = await svc
    .from('engagements')
    .select('id')
    .or('name.ilike.E2E %,name.ilike.Smoke %,name.ilike.HITL Test%,name.ilike.%test 178%');
  const engIds = (engs ?? []).map((e: { id: string }) => e.id);
  if (engIds.length) {
    for (const t of ['findings', 'runs', 'scope_targets', 'authorizations', 'sessions', 'reports', 'audit_events']) {
      await svc.from(t).delete().in('engagement_id', engIds);
    }
    await svc.from('engagements').delete().in('id', engIds);
  }
  await svc.from('clients').delete().ilike('name', 'E2E %');

  // Stray "E2E Firm" orgs (only created if onboarding fired) → memberships + org.
  const { data: orgs } = await svc.from('organizations').select('id').ilike('name', 'E2E Firm%');
  const orgIds = (orgs ?? []).map((o: { id: string }) => o.id);
  if (orgIds.length) {
    for (const t of ['clients', 'engagements', 'audit_events', 'llm_settings', 'memberships']) {
      await svc.from(t).delete().in('org_id', orgIds);
    }
    await svc.from('organizations').delete().in('id', orgIds);
  }
  console.log(`[e2e teardown] purged ${engIds.length} engagement(s), ${orgIds.length} stray org(s)`);
}
