import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Load the repo-root .env (gitignored). Two levels up from apps/control-plane/src.
loadEnv({ path: resolve(__dirname, '../../../.env') });

export type PgConfig = pg.PoolConfig;

/** Direct Postgres connection to the self-hosted Supabase, for migrations + RLS tests. */
export function pgConfig(): PgConfig {
  const host = process.env.PGHOST;
  const password = process.env.PGPASSWORD;
  if (!host || !password) {
    throw new Error('PGHOST / PGPASSWORD not set — copy .env.example to .env and fill in.');
  }
  // Supavisor (the pooler on :5432/:6543) routes by tenant: the connection user
  // must be `<db_user>.<tenant_id>` unless it already carries the tenant.
  let user = process.env.PGUSER ?? 'postgres';
  const tenant = process.env.POOLER_TENANT_ID;
  if (tenant && !user.includes('.')) {
    user = `${user}.${tenant}`;
  }
  return {
    host,
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'postgres',
    user,
    password,
    // Supavisor session-mode pooler terminates TLS at the gateway; self-hosted dev is plaintext.
    ssl: false,
    connectionTimeoutMillis: 10_000,
  };
}

export function newPool(overrides: Partial<PgConfig> = {}): pg.Pool {
  return new pg.Pool({ ...pgConfig(), ...overrides });
}
