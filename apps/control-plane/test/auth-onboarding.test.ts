/**
 * E2E (BUILD-PLAN §3): the M1 auth + multi-tenancy vertical slice, against live
 * Supabase — sign-up (confirmed) → sign-in (JWT) → bootstrap_org (tenant provision)
 * → tenant-scoped read/write through RLS, and cross-tenant denial.
 *
 * Ephemeral users/orgs are created via the admin API and fully torn down. No data
 * is seeded into the product (see the no-mock-data project rule).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, serviceClient } from '../src/supabase.ts';

const admin = serviceClient();
const stamp = Date.now();
const PWD = 'Test-Passw0rd!';
const emailA = `rc-e2e-a-${stamp}@example.test`;
const emailB = `rc-e2e-b-${stamp}@example.test`;

let userAId = '';
let userBId = '';
let orgAId = '';

async function createConfirmedUser(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PWD,
    email_confirm: true,
  });
  if (error) throw error;
  return data.user!.id;
}

async function signIn(email: string): Promise<SupabaseClient> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email, password: PWD });
  if (error) throw error;
  return client;
}

beforeAll(async () => {
  userAId = await createConfirmedUser(emailA);
  userBId = await createConfirmedUser(emailB);
});

afterAll(async () => {
  if (orgAId) await admin.from('organizations').delete().eq('id', orgAId);
  if (userAId) await admin.auth.admin.deleteUser(userAId);
  if (userBId) await admin.auth.admin.deleteUser(userBId);
});

describe('M1 auth + tenancy E2E', () => {
  it('a new user has no memberships until onboarding', async () => {
    const a = await signIn(emailA);
    const { data } = await a.from('memberships').select('org_id');
    expect(data).toEqual([]);
  });

  it('bootstrap_org provisions a tenant and makes the caller owner', async () => {
    const a = await signIn(emailA);
    const { data: orgId, error } = await a.rpc('bootstrap_org', { org_name: `E2E Firm ${stamp}` });
    expect(error).toBeNull();
    expect(typeof orgId).toBe('string');
    orgAId = orgId as string;

    const { data: mems } = await a
      .from('memberships')
      .select('org_id, role, organizations(name)')
      .single();
    expect(mems?.org_id).toBe(orgAId);
    expect(mems?.role).toBe('owner');
  });

  it('owner can create a client in their org', async () => {
    const a = await signIn(emailA);
    const { data, error } = await a
      .from('clients')
      .insert({ org_id: orgAId, name: 'Live Client' })
      .select('id, name')
      .single();
    expect(error).toBeNull();
    expect(data?.name).toBe('Live Client');
  });

  it('bootstrap wrote an immutable audit event', async () => {
    const a = await signIn(emailA);
    const { data } = await a
      .from('audit_events')
      .select('action, decision')
      .eq('action', 'org.bootstrap');
    expect(data?.[0]?.decision).toBe('allowed');
  });

  it('a different tenant (user B) cannot see org A data (RLS)', async () => {
    const b = await signIn(emailB);
    const { data: clients } = await b.from('clients').select('id').eq('org_id', orgAId);
    expect(clients).toEqual([]);
    const { data: mems } = await b.from('memberships').select('org_id');
    expect(mems).toEqual([]); // B hasn't onboarded; sees nothing
  });

  it('user B cannot insert into org A even with the id (WITH CHECK blocks it)', async () => {
    const b = await signIn(emailB);
    const { error } = await b.from('clients').insert({ org_id: orgAId, name: 'evil' });
    expect(error).not.toBeNull();
    expect(error?.message).toMatch(/row-level security/i);
  });
});
