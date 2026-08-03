/**
 * GUARD (Rule 1 — fork the engine, own the business layer): RedCell must NEVER perform
 * testing itself. PentAGI is the ONLY authorized execution path. This test proves that
 * when the engine is unavailable a dispatched run FAILS CLOSED — no recon, no scan, no
 * exploitation, and zero findings produced by RedCell. Ephemeral fixtures, torn down.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serviceClient } from '../src/supabase.ts';
import { executeRun } from '../src/runs/executor.ts';

const svc = serviceClient();
const ORG = '00000000-0000-4000-d000-0000000000d1';
const CLIENT = '00000000-0000-4000-d000-00000000c1d1';
const ENG = '00000000-0000-4000-d000-0000000000e1';
const LAB = '10.88.12.226';

beforeAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
  await svc.from('organizations').insert({ id: ORG, name: 'Lab Firm', slug: 'lab-firm-e2e' });
  await svc.from('clients').insert({ id: CLIENT, org_id: ORG, name: 'Lab Client' });
  await svc
    .from('engagements')
    .insert({ id: ENG, org_id: ORG, client_id: CLIENT, name: 'Lab Recon', status: 'active' });
  // Valid signed authorization + in-scope target so the DB dispatch gate lets the run insert.
  await svc.from('scope_targets').insert({
    org_id: ORG,
    engagement_id: ENG,
    kind: 'cidr',
    value: `${LAB}/32`,
    in_scope: true,
  });
  await svc.from('authorizations').insert({
    org_id: ORG,
    engagement_id: ENG,
    status: 'authorized',
    approver_name: 'Lab Approver',
    approver_email: 'approver@lab.test',
    signature: 'attn:e2e:signed',
    valid_from: new Date(Date.now() - 86400000).toISOString(),
    valid_to: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
}, 30_000);

afterAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
});

describe('no fallback executor (Rule 1)', () => {
  it('fails a run closed when the engine is unavailable — RedCell runs no native testing', async () => {
    const savedUrl = process.env.ENGINE_GRAPHQL_URL;
    process.env.ENGINE_GRAPHQL_URL = ''; // force engineConfigured() === false
    try {
      const { data: run, error } = await svc
        .from('runs')
        .insert({ org_id: ORG, engagement_id: ENG, objective: 'Recon of lab range', status: 'queued' })
        .select('id')
        .single();
      expect(error).toBeNull();
      const runId = (run as { id: string }).id;

      await executeRun(runId);

      const { data: after } = await svc.from('runs').select('status').eq('id', runId).single();
      expect(after?.status).toBe('failed');

      // ZERO findings may be produced by RedCell — the engine is the only tester.
      const { data: findings } = await svc.from('findings').select('id').eq('run_id', runId);
      expect((findings ?? []).length).toBe(0);

      const { data: ev } = await svc
        .from('audit_events')
        .select('action, subject')
        .contains('meta', { run_id: runId });
      const events = ev ?? [];
      // Failure is audited as engine-unavailable…
      expect(
        events.some(
          (e) => e.action === 'run.error' && /engine unavailable|no fallback/i.test(String(e.subject)),
        ),
      ).toBe(true);
      // …and NO native recon/scan/exploit action ever appears.
      expect(
        events.some((e) => ['recon.scan', 'recon.result', 'triage', 'exploit.run'].includes(e.action)),
      ).toBe(false);
    } finally {
      process.env.ENGINE_GRAPHQL_URL = savedUrl;
    }
  }, 30_000);
});
