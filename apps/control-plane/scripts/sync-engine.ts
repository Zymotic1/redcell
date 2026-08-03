/**
 * One-off: push the org's LLM governance (enabled providers + decrypted keys) into the
 * PentAGI engine env and recreate the container. Wires the same path the settings UI
 * triggers, run manually so the engine picks up the current OpenAI key now.
 */
import { newPool } from '../src/db.ts';
import { providerKeyStatuses } from '../src/secrets/keystore.ts';
import { engineSyncEnabled, syncEngineForOrg } from '../src/engine/sync.ts';

const ENG = process.argv[2]; // optional engagement id prefix; else newest engagement's org
const pool = newPool();
const c = await pool.connect();
let orgId: string | undefined;
try {
  const q = ENG
    ? await c.query(`select org_id from public.engagements where id::text like $1 limit 1`, [`${ENG}%`])
    : await c.query(
        `select e.org_id from public.runs r join public.engagements e on e.id=r.engagement_id
         order by r.created_at desc limit 1`,
      );
  orgId = q.rows[0]?.org_id as string | undefined;
} finally {
  c.release();
  await pool.end();
}
if (!orgId) { console.log('no org found'); process.exit(1); }

console.log('org:', orgId);
console.log('ENGINE_SYNC_ENABLED:', engineSyncEnabled());
const statuses = await providerKeyStatuses(orgId);
for (const s of statuses) console.log(`  ${s.provider}: configured=${s.configured} source=${s.source} baseUrl=${s.baseUrl}`);

console.log('\nsyncing engine…');
const res = await syncEngineForOrg(orgId);
console.log(JSON.stringify(res, null, 2));
