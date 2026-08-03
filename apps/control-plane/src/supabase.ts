import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env') });

function url(): string {
  const u = process.env.SUPABASE_URL;
  if (!u) throw new Error('SUPABASE_URL not set');
  return u;
}

/** Anon client — represents an unauthenticated/soon-to-be-authenticated browser user. */
export function anonClient(): SupabaseClient {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) throw new Error('SUPABASE_ANON_KEY not set');
  return createClient(url(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Service-role client — control-plane backend privilege (bypasses RLS). Server only. */
export function serviceClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY not set');
  return createClient(url(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}
