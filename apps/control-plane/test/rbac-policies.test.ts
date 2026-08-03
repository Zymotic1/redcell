/**
 * SECURITY TEST: RBAC is enforced at the DATA layer (migration 0005), not just the
 * gateway. A non-privileged member (analyst) can READ tenant data but cannot WRITE
 * user-managed tables, and NO authenticated role can write the trust tables
 * (authorizations/runs/findings/reports) — those are service_role-only. Enforcement
 * is path-independent: a direct PostgREST/DB call is bounded the same as the API.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { newPool } from '../src/db.ts';

const pool = newPool();
const ORG = '00000000-0000-4000-e000-0000000000e1';
const OWNER = '00000000-0000-4000-e000-00000000006f';
const ANALYST = '00000000-0000-4000-e000-0000000000a7';
const CLIENT = '00000000-0000-4000-e000-00000000c1e1';
const ENG = '00000000-0000-4000-e000-0000000000e9';

async function q(sql: string, params: unknown[] = []) {
  const c = await pool.connect();
  try {
    return await c.query(sql, params);
  } finally {
    c.release();
  }
}

/** Run inside a transaction acting as the given user (RLS-subject). */
async function asUser<T>(userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ]);
    return await fn(c);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

beforeAll(async () => {
  await q('delete from organizations where id = $1', [ORG]);
  await q(`insert into organizations(id,name,slug) values ($1,'RBAC Firm','rbac-firm-test')`, [ORG]);
  await q(`insert into memberships(org_id,user_id,role) values ($1,$2,'owner'),($1,$3,'analyst')`, [
    ORG,
    OWNER,
    ANALYST,
  ]);
  await q(`insert into clients(id,org_id,name) values ($1,$2,'Seed Client')`, [CLIENT, ORG]);
  await q(
    `insert into engagements(id,org_id,client_id,name,status) values ($1,$2,$3,'RBAC Eng','scoping')`,
    [ENG, ORG, CLIENT],
  );
});

afterAll(async () => {
  await q('delete from organizations where id = $1', [ORG]);
  await pool.end();
});

describe('RBAC at the data layer', () => {
  it('an analyst (member) CAN read tenant data', async () => {
    const names = await asUser(ANALYST, async (c) => {
      const r = await c.query('select name from clients where org_id = $1', [ORG]);
      return r.rows.map((x) => x.name);
    });
    expect(names).toContain('Seed Client');
  });

  it('an analyst CANNOT create a client (needs owner/admin/lead)', async () => {
    await expect(
      asUser(ANALYST, async (c) => {
        await c.query(`insert into clients(org_id,name) values ($1,'Analyst Co')`, [ORG]);
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('an analyst CANNOT add a scope target', async () => {
    await expect(
      asUser(ANALYST, async (c) => {
        await c.query(
          `insert into scope_targets(org_id,engagement_id,kind,value,in_scope) values ($1,$2,'host','10.0.0.1',true)`,
          [ORG, ENG],
        );
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('an OWNER CAN create a client', async () => {
    const ok = await asUser(OWNER, async (c) => {
      const r = await c.query(`insert into clients(org_id,name) values ($1,'Owner Co') returning id`, [
        ORG,
      ]);
      return r.rowCount;
    });
    expect(ok).toBe(1);
  });

  it('NO authenticated role can write authorizations directly (service_role only)', async () => {
    // The signature can no longer be self-manufactured via PostgREST.
    await expect(
      asUser(OWNER, async (c) => {
        await c.query(
          `insert into authorizations(org_id,engagement_id,status,approver_name,signature) values ($1,$2,'authorized','X','forged')`,
          [ORG, ENG],
        );
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('NO authenticated role can insert findings directly (system-generated only)', async () => {
    await expect(
      asUser(OWNER, async (c) => {
        await c.query(`insert into findings(org_id,engagement_id,title) values ($1,$2,'fake')`, [
          ORG,
          ENG,
        ]);
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('members can still READ authorizations + findings (tenant-scoped)', async () => {
    const okRead = await asUser(ANALYST, async (c) => {
      await c.query('select id from authorizations where org_id = $1', [ORG]);
      await c.query('select id from findings where org_id = $1', [ORG]);
      return true;
    });
    expect(okRead).toBe(true);
  });
});
