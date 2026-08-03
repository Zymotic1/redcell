/**
 * Migration runner — applies db/migrations/*.sql in filename order against the
 * self-hosted Supabase Postgres, tracking applied files in schema_migrations.
 * Each file runs inside a transaction so a failure leaves nothing half-applied.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { newPool } from '../src/db.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(__dirname, '../db/migrations');

async function main() {
  const pool = newPool();
  const client = await pool.connect();
  try {
    await client.query(`
      create table if not exists public.schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );
    `);
    const applied = new Set(
      (await client.query<{ name: string }>('select name from public.schema_migrations')).rows.map(
        (r) => r.name,
      ),
    );

    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    let ran = 0;
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`  = ${file} (already applied)`);
        continue;
      }
      const sql = readFileSync(resolve(migrationsDir, file), 'utf8');
      process.stdout.write(`  + ${file} ... `);
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into public.schema_migrations(name) values ($1)', [file]);
        await client.query('commit');
        console.log('ok');
        ran++;
      } catch (err) {
        await client.query('rollback');
        console.log('FAILED');
        throw err;
      }
    }
    console.log(`\nDone. ${ran} migration(s) applied, ${files.length} total.`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
