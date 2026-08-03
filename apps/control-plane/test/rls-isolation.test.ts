/**
 * SECURITY TEST (BUILD-PLAN §3): RLS tenant isolation.
 *
 * Proves that a user authenticated into org A cannot read, or write into, org B
 * — enforced by Postgres RLS, not application code. We emulate PostgREST's JWT
 * context by SET ROLE authenticated + setting request.jwt.claims (which Supabase's
 * auth.uid() reads), then assert cross-tenant queries return nothing / are rejected.
 *
 * Runs against the real self-hosted Supabase. Seeds are created as the superuser
 * (bypasses RLS) and torn down at the end.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { newPool } from '../src/db.ts';

const pool = newPool();

// Deterministic ids so teardown is reliable even if a prior run half-completed.
const ORG_A = '00000000-0000-4000-a000-0000000000a1';
const ORG_B = '00000000-0000-4000-b000-0000000000b1';
const USER_A = '00000000-0000-4000-a000-00000000000a';
const USER_B = '00000000-0000-4000-b000-00000000000b';
const CLIENT_A = '00000000-0000-4000-a000-00000000c1a1';
const CLIENT_B = '00000000-0000-4000-b000-00000000c1b1';

async function seed() {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(
      `insert into organizations(id,name,slug) values
         ($1,'Firm A','firm-a-test'),($2,'Firm B','firm-b-test')
       on conflict (id) do nothing`,
      [ORG_A, ORG_B],
    );
    await c.query(
      `insert into memberships(org_id,user_id,role) values
         ($1,$3,'owner'),($2,$4,'owner')
       on conflict (org_id,user_id) do nothing`,
      [ORG_A, ORG_B, USER_A, USER_B],
    );
    await c.query(
      `insert into clients(id,org_id,name) values
         ($1,$3,'Acme A'),($2,$4,'Acme B')
       on conflict (id) do nothing`,
      [CLIENT_A, CLIENT_B, ORG_A, ORG_B],
    );
    await c.query('commit');
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

async function teardown() {
  const c = await pool.connect();
  try {
    // Cascades to memberships/clients via FK on delete cascade.
    await c.query('delete from organizations where id = any($1)', [[ORG_A, ORG_B]]);
  } finally {
    c.release();
  }
}

/** Run `fn` inside a transaction acting as the given user (RLS-subject). */
async function asUser<T>(userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    // set_config(local=true) so it resets at transaction end; auth.uid() reads this.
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
  await teardown(); // clean any leftovers from a failed prior run
  await seed();
});
afterAll(async () => {
  await teardown();
  await pool.end();
});

describe('RLS tenant isolation', () => {
  it('auth.uid() resolves from the injected JWT claim', async () => {
    const uid = await asUser(USER_A, async (c) => {
      const r = await c.query<{ uid: string }>('select auth.uid() as uid');
      return r.rows[0]?.uid;
    });
    expect(uid).toBe(USER_A);
  });

  it('user A sees only org A clients', async () => {
    const names = await asUser(USER_A, async (c) => {
      const r = await c.query<{ name: string }>('select name from clients order by name');
      return r.rows.map((x) => x.name);
    });
    expect(names).toEqual(['Acme A']);
    expect(names).not.toContain('Acme B');
  });

  it('user B sees only org B clients', async () => {
    const names = await asUser(USER_B, async (c) => {
      const r = await c.query<{ name: string }>('select name from clients order by name');
      return r.rows.map((x) => x.name);
    });
    expect(names).toEqual(['Acme B']);
  });

  it('user A cannot read org B rows even by explicit id', async () => {
    const count = await asUser(USER_A, async (c) => {
      const r = await c.query('select id from clients where id = $1', [CLIENT_B]);
      return r.rowCount;
    });
    expect(count).toBe(0);
  });

  it('user A cannot INSERT a client into org B (WITH CHECK blocks it)', async () => {
    await expect(
      asUser(USER_A, async (c) => {
        await c.query(`insert into clients(org_id,name) values ($1,'Injected')`, [ORG_B]);
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('user A cannot UPDATE an org B client into visibility', async () => {
    const affected = await asUser(USER_A, async (c) => {
      const r = await c.query(`update clients set name='hijacked' where id = $1`, [CLIENT_B]);
      return r.rowCount;
    });
    // RLS makes the row invisible → update matches nothing.
    expect(affected).toBe(0);
  });
});
