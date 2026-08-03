# RedCell — Deployment Modes

RedCell is built to ship **two ways from one codebase** (root CLAUDE.md; BUILD-PLAN M7). Nothing in
the apps hardcodes a hosting assumption — every app resolves its config through
`@redcell/config` → `resolveDeployment(env)`, so switching modes is an **env change, not a code
change**.

## Modes

| | `saas` (default) | `self-hosted` |
|---|---|---|
| Who runs it | We host the multi-tenant offering | The client runs the whole stack in their VPC / on-prem / air-gapped |
| Database + auth | Our managed Supabase | **The client's own Supabase** (e.g. `10.88.12.31`) |
| Marketing landing (`/`) | on | off → `/` redirects to `/login` |
| Public signup | on | off (admin-provisioned) — override with `PUBLIC_SIGNUP=true` |
| Billing (Stripe) | on | off |
| Air-gap (private models, zero egress) | n/a | `AIR_GAPPED=true` |

Set the mode with `DEPLOYMENT_MODE` / `VITE_DEPLOYMENT_MODE` = `saas` \| `self-hosted`.
Feature flags (`PUBLIC_SIGNUP`, `MARKETING_LANDING`, `BILLING`, `AIR_GAPPED`) override the per-mode
defaults. See `packages/config/src/index.ts` and its tests for the exact resolution.

## What makes self-host clean

- **One data+auth+tenancy layer = Supabase.** A self-hoster points `SUPABASE_URL` / `PGHOST` at
  their own instance and runs the same migrations (`pnpm db:migrate`). RLS enforces tenancy
  identically in both modes — proven by `apps/control-plane/test/rls-isolation.test.ts`.
- **No secrets in the image.** All secrets come from env / the secret manager (`.env` is gitignored).
- **Same product surface.** Landing/billing simply flag off; the console, engagements, runs, and
  (M2+) the engine are identical.

## Run it

```bash
cp .env.example .env          # fill in Supabase URL + keys (+ PGHOST/PGPASSWORD for migrations)
pnpm install
pnpm db:migrate               # apply the domain schema + RLS to your Supabase
pnpm db:test                  # prove RLS isolation + auth/onboarding E2E against it
pnpm --filter @redcell/web dev   # console at http://localhost:3000
```

## Still to come (M7)

A bundled self-host artifact (docker-compose layering the web + control-plane + the PentAGI engine
container on top of a client's Supabase) and air-gap hardening land in commercial hardening. The
config seam and env contract above are the foundation those build on.
