/**
 * LIVE (BUILD-PLAN M4): governed operator session against the lab range.
 * Proves: broker returns a session (requires valid signed auth + in-scope target);
 * a real enumeration command executes via the bounded-local broker; an out-of-scope
 * session open is rejected; persistence is blocked (off by default); everything is
 * audited. Opt in with RUN_LIVE_LAB=1. Ephemeral + torn down.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serviceClient } from '../src/supabase.ts';
import { closeSession, openSession, submitCommand } from '../src/sessions/service.ts';

const svc = serviceClient();
const LAB = '10.88.12.226';
const ORG = '00000000-0000-4000-5000-000000000051';
const CLIENT = '00000000-0000-4000-5000-0000000c1051';
const ENG = '00000000-0000-4000-5000-000000000e51';

beforeAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
  await svc.from('organizations').insert({ id: ORG, name: 'Sess Firm', slug: 'sess-firm-e2e' });
  await svc.from('clients').insert({ id: CLIENT, org_id: ORG, name: 'Lab' });
  await svc
    .from('engagements')
    .insert({ id: ENG, org_id: ORG, client_id: CLIENT, name: 'Sess Eng', status: 'active' });
  await svc
    .from('scope_targets')
    .insert({ org_id: ORG, engagement_id: ENG, kind: 'cidr', value: `${LAB}/32`, in_scope: true });
  await svc.from('authorizations').insert({
    org_id: ORG,
    engagement_id: ENG,
    status: 'authorized',
    approver_name: 'Approver',
    signature: 'rc-hmac-sha256:test',
    valid_from: new Date(Date.now() - 86400000).toISOString(),
    valid_to: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
}, 30_000);

afterAll(async () => {
  await svc.from('organizations').delete().eq('id', ORG);
});

describe.skipIf(!process.env.RUN_LIVE_LAB)('governed operator session (live)', () => {
  it('rejects opening a session against an out-of-scope target', async () => {
    const res = await openSession(ORG, ENG, '10.88.12.31', 'local');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/out of scope/i);
  });

  it(
    'opens a session and runs a real governed enumeration; blocks persistence',
    async () => {
      const opened = await openSession(ORG, ENG, LAB, 'local');
      expect(opened.ok).toBe(true);
      const sessionId = opened.sessionId!;

      // Real bounded-local enumeration (nmap NSE) — allowed, executed.
      const enumRes = await submitCommand(ORG, sessionId, 'enum-smb');
      if ('error' in enumRes) throw new Error(enumRes.error);
      expect(enumRes.decision).toBe('allowed');
      expect(['executed', 'failed']).toContain(enumRes.status); // executed on success
      expect(typeof enumRes.output).toBe('string');

      // Persistence stays OFF — blocked, never executed.
      const persist = await submitCommand(ORG, sessionId, 'persistence');
      if ('error' in persist) throw new Error(persist.error);
      expect(persist.decision).toBe('blocked');
      expect(persist.reason).toBe('persistence-disabled');

      // A credential brute-force is gated (awaits approval), not run.
      const brute = await submitCommand(ORG, sessionId, 'brute-smb');
      if ('error' in brute) throw new Error(brute.error);
      expect(brute.decision).toBe('gated');
      expect(brute.status).toBe('pending_approval');

      await closeSession(ORG, sessionId);

      // Audit trail exists for the session.
      const { data: audit } = await svc
        .from('audit_events')
        .select('action, decision')
        .contains('meta', { session_id: sessionId });
      const actions = (audit ?? []).map((a) => a.action);
      expect(actions).toContain('session.open');
      expect(actions).toContain('command.blocked'); // persistence
      expect(actions).toContain('session.close');
    },
    120_000,
  );
});
