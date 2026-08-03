/**
 * LIVE E2E (BUILD-PLAN M2): governed run against the real lab range.
 * Seeds an engagement with scope (10.88.12.226/32) + a valid signed authorization
 * + LLM config, dispatches a run through the DB gate, executes real recon (nmap +
 * HTTP + LLM triage), and asserts real findings persist and ONLY the in-scope host
 * was touched (the DB host 10.88.12.31 must never appear). Ephemeral + torn down.
 *
 * Requires the lab range reachable and ANTHROPIC_API_KEY set. Skips triage-provider
 * assertions gracefully if the key is absent (falls back to deterministic findings).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serviceClient } from '../src/supabase.ts';
import { executeRun, resumeRun } from '../src/runs/executor.ts';

const svc = serviceClient();
const LAB = '10.88.12.226';
const ORG = '00000000-0000-4000-d000-0000000000d1';
const CLIENT = '00000000-0000-4000-d000-00000000c1d1';
const ENG = '00000000-0000-4000-d000-0000000000e1';

beforeAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
  await svc.from('organizations').insert({ id: ORG, name: 'Lab Firm', slug: 'lab-firm-e2e' });
  await svc.from('clients').insert({ id: CLIENT, org_id: ORG, name: 'Lab Client' });
  await svc
    .from('engagements')
    .insert({ id: ENG, org_id: ORG, client_id: CLIENT, name: 'Lab Recon', status: 'active' });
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
  // Use Anthropic Haiku for cheap, real LLM triage when a key is present.
  if (process.env.ANTHROPIC_API_KEY) {
    await svc.from('llm_settings').insert({
      org_id: ORG,
      provider: 'anthropic',
      model: 'claude-haiku-4-5',
      mode: 'public',
    });
  }
}, 30_000);

afterAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
});

// Live lab scan + LLM spend — opt in with RUN_LIVE_LAB=1 (needs the lab reachable).
describe.skipIf(!process.env.RUN_LIVE_LAB)('governed run pipeline (live)', () => {
  it(
    'dispatches a gated run, scans the in-scope lab host, and persists real findings',
    async () => {
      const { data: run, error } = await svc
        .from('runs')
        .insert({ org_id: ORG, engagement_id: ENG, objective: 'Recon of lab range', status: 'queued' })
        .select('id')
        .single();
      expect(error).toBeNull();
      const runId = (run as { id: string }).id;

      // Recon phase runs, then the run PAUSES at the HITL exploit gate.
      await executeRun(runId);
      const { data: pausedRun } = await svc
        .from('runs')
        .select('status')
        .eq('id', runId)
        .single();
      expect(pausedRun?.status).toBe('awaiting_approval');

      // Approve the gated exploit-class action → run resumes and completes.
      await resumeRun(runId, true);
      const { data: finalRun } = await svc
        .from('runs')
        .select('status')
        .eq('id', runId)
        .single();
      expect(finalRun?.status).toBe('completed');

      const { data: findings } = await svc
        .from('findings')
        .select('title, target, severity')
        .eq('run_id', runId);
      expect((findings ?? []).length).toBeGreaterThan(0);

      // Every finding must reference the in-scope host; the DB host must never appear.
      for (const f of findings ?? []) {
        expect(String(f.target)).toContain(LAB);
        expect(String(f.target)).not.toContain('10.88.12.31');
      }
      // Recon should have observed at least one of the known open lab services.
      const targets = (findings ?? []).map((f) => String(f.target)).join(' ');
      expect(/300[01]|3306|8080|3277\d|3276\d/.test(targets)).toBe(true);

      // Activity trail: start → scan → HITL request → approval → complete.
      const { data: activity } = await svc
        .from('audit_events')
        .select('action')
        .contains('meta', { run_id: runId });
      const actions = (activity ?? []).map((a) => a.action);
      expect(actions).toContain('run.start');
      expect(actions).toContain('recon.scan');
      expect(actions).toContain('hitl.request');
      expect(actions).toContain('hitl.approve');
      expect(actions).toContain('run.complete');
    },
    180_000,
  );
});
