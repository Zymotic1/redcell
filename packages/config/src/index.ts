/**
 * Deployment-mode abstraction.
 *
 * RedCell ships two ways (root CLAUDE.md / BUILD-PLAN M7):
 *   - `saas`        — the hosted multi-tenant offering we run.
 *   - `self-hosted` — a client runs the whole stack (incl. their own Supabase),
 *                     optionally air-gapped with private models.
 *
 * Nothing in the apps hardcodes SaaS assumptions. Every app resolves its config
 * from injected env (import.meta.env in the browser, process.env in node) through
 * this one function, so a self-hoster only changes env — never code.
 */
export type DeploymentMode = 'saas' | 'self-hosted';

export interface EnvSource {
  [key: string]: string | undefined;
}

export interface DeploymentConfig {
  mode: DeploymentMode;
  supabaseUrl: string;
  supabaseAnonKey: string;
  /** Marketing/landing + public signup only make sense for the hosted SaaS. */
  features: {
    publicSignup: boolean;
    marketingLanding: boolean;
    billing: boolean;
    /** Air-gapped self-host: no external network egress (private models only). */
    airGapped: boolean;
  };
}

function bool(v: string | undefined, dflt: boolean): boolean {
  if (v == null || v === '') return dflt;
  return v === '1' || v.toLowerCase() === 'true';
}

/** Resolve deployment config from any env source. Throws if required keys are absent. */
export function resolveDeployment(env: EnvSource): DeploymentConfig {
  const mode: DeploymentMode =
    env.DEPLOYMENT_MODE === 'self-hosted' || env.VITE_DEPLOYMENT_MODE === 'self-hosted'
      ? 'self-hosted'
      : 'saas';

  const supabaseUrl = env.VITE_SUPABASE_URL ?? env.SUPABASE_URL ?? '';
  const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY ?? env.SUPABASE_ANON_KEY ?? '';
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Missing SUPABASE_URL / SUPABASE_ANON_KEY (see .env.example).');
  }

  const airGapped = bool(env.VITE_AIR_GAPPED ?? env.AIR_GAPPED, false);
  const isSaas = mode === 'saas';

  return {
    mode,
    supabaseUrl,
    supabaseAnonKey,
    features: {
      // Self-host defaults: no marketing page, signup gated to admins, no billing.
      publicSignup: bool(env.VITE_PUBLIC_SIGNUP ?? env.PUBLIC_SIGNUP, isSaas),
      marketingLanding: bool(env.VITE_MARKETING_LANDING ?? env.MARKETING_LANDING, isSaas),
      billing: bool(env.VITE_BILLING ?? env.BILLING, isSaas),
      airGapped,
    },
  };
}
