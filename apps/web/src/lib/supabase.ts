import { createClient } from '@supabase/supabase-js';
import { deployment } from './config.ts';

/**
 * Single Supabase browser client. Uses the anon (publishable) key; every request
 * carries the logged-in user's JWT so Postgres RLS enforces tenant isolation.
 * The service-role key is NEVER used in the browser.
 */
export const supabase = createClient(deployment.supabaseUrl, deployment.supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
