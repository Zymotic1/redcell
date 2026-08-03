/**
 * SECURITY TEST (BUILD-PLAN M1): "no run without a valid signed authorization",
 * enforced at the DB — not the UI. Builds an engagement graph, then proves the
 * BEFORE INSERT trigger on `runs` blocks dispatch until BOTH scope and a valid
 * signed authorization exist, and blocks again once authorization expires.
 *
 * Ephemeral fixtures created + torn down here (test-only). No product seed data.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPool } from '../src/db.ts';

const pool = newPool();

const ORG = '00000000-0000-4000-c000-0000000000c1';
const CLIENT = '00000000-0000-4000-c000-00000000c1c1';
const ENG = '00000000-0000-4000-c000-0000000000e1';

async function q(sql: string, params: unknown[] = []) {
  const c = await pool.connect();
  try {
    return await c.query(sql, params);
  } finally {
    c.release();
  }
}

async function insertRun(): Promise<{ ok: boolean; err?: string }> {
  try {
    await q(`insert into runs(org_id, engagement_id, objective) values ($1,$2,$3)`, [
      ORG,
      ENG,
      'recon of lab range',
    ]);
    return { ok: true };
  } catch (e) {
    return { ok: false, err: (e as Error).message };
  }
}

beforeAll(async () => {
  await q('delete from organizations where id = $1', [ORG]);
  await q(`insert into organizations(id,name,slug) values ($1,'Gate Firm','gate-firm-test')`, [ORG]);
  await q(`insert into clients(id,org_id,name) values ($1,$2,'Lab Client')`, [CLIENT, ORG]);
  await q(
    `insert into engagements(id,org_id,client_id,name,status) values ($1,$2,$3,'Lab Eng','scoping')`,
    [ENG, ORG, CLIENT],
  );
});

afterAll(async () => {
  await q('delete from organizations where id = $1', [ORG]);
  await pool.end();
});

describe('run dispatch gate (DB-enforced)', () => {
  it('blocks a run with no scope and no authorization', async () => {
    const r = await insertRun();
    expect(r.ok).toBe(false);
    expect(r.err).toMatch(/dispatch blocked/i);
  });

  it('still blocks with scope but no authorization', async () => {
    await q(
      `insert into scope_targets(org_id,engagement_id,kind,value,in_scope)
       values ($1,$2,'cidr','10.88.12.226/32',true)`,
      [ORG, ENG],
    );
    const r = await insertRun();
    expect(r.ok).toBe(false);
  });

  it('still blocks with an UNSIGNED authorization', async () => {
    await q(
      `insert into authorizations(org_id,engagement_id,status,approver_name,valid_from,valid_to)
       values ($1,$2,'authorized','Jane Approver', now() - interval '1 day', now() + interval '30 days')`,
      [ORG, ENG],
    );
    const r = await insertRun();
    expect(r.ok).toBe(false); // signature missing
  });

  it('allows a run once scope + a valid SIGNED authorization exist', async () => {
    await q(
      `update authorizations set signature = 'signed-hash-abc', evidence_url='https://roe/doc'
       where engagement_id = $1`,
      [ENG],
    );
    const r = await insertRun();
    expect(r.ok).toBe(true);
  });

  it('blocks again once the authorization is expired', async () => {
    await q(
      `update authorizations set valid_to = now() - interval '1 hour' where engagement_id = $1`,
      [ENG],
    );
    const r = await insertRun();
    expect(r.ok).toBe(false);
  });

  it('blocks when authorization is revoked', async () => {
    await q(
      `update authorizations set status='revoked', valid_to = now() + interval '30 days'
       where engagement_id = $1`,
      [ENG],
    );
    const r = await insertRun();
    expect(r.ok).toBe(false);
  });
});
