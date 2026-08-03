/**
 * Admin-provision a confirmed user (the self-hosted onboarding path, and how we
 * seed a login for validation). Usage:
 *   pnpm --filter @redcell/control-plane exec tsx scripts/create-user.ts <email> <password>
 *
 * Creates the auth user with email_confirm=true so they can log in immediately.
 * This provisions a *login account* only — it does not create any product data
 * (orgs/engagements/findings); those come from the app + live runs.
 */
import { serviceClient } from '../src/supabase.ts';

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Usage: create-user.ts <email> <password>');
    process.exit(1);
  }
  const admin = serviceClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) {
    console.error('Failed:', error.message);
    process.exit(1);
  }
  console.log(`Created confirmed user ${email} (id ${data.user!.id}).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
