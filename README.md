# RedCell

> Codename — replace with your brand.

A commercial, multi-tenant SaaS for penetration-testing firms to run autonomous AI agents against
**authorized** targets. Built by forking the MIT-licensed **PentAGI** engine and wrapping it in the
multi-tenancy, authorization, compliance, billing, and **engagement-based UX** that PentAGI does not
ship.

## What makes it a product (not just an agent)
- **Engagement-first experience** — organized around clients & projects, not a chat box.
- **Authorization & Scope Engine** — no run without signed authorization; scope enforced at the
  network layer.
- **Compliance Profile Engine** — PCI / HIPAA / GDPR / NIST / SOC 2 as swappable profiles.
- **Multi-tenant, hardened sandboxing, billing, enterprise SSO.**

## Repo map
| Path | What |
|------|------|
| `apps/web` | Engagement-based React/TS console |
| `apps/control-plane` | Business layer: auth, tenancy, authorization, compliance, billing (your moat) |
| `apps/engine` | Forked PentAGI (agents, flows, tools, LLM router, KB, reports) |
| `packages/design-system` | Tokens + components + white-label |
| `infra` | Sandbox hardening, deployment, data stores |
| `docs` | Architecture, UX spec, licensing, compliance |

## Start here
1. Root **`CLAUDE.md`** — the strategy and conventions.
2. **`docs/ARCHITECTURE.md`** and **`docs/UI-UX-DESIGN.md`**.
3. The `CLAUDE.md` in whichever app you're building.

---

# Install & Run

RedCell is a **pnpm monorepo** with three runtime tiers you start independently:

| Tier | Package / dir | Command | Listens on |
|------|---------------|---------|-----------|
| **Engine** (forked PentAGI, Go) | `apps/engine` | `docker compose up -d` | `https://localhost:8443` |
| **Control plane** (gateway, Node/TS) | `apps/control-plane` | `pnpm --filter @redcell/control-plane serve` | `http://localhost:8787` |
| **Web console** (React/Vite) | `apps/web` | `pnpm --filter @redcell/web dev` | `http://localhost:3000` |

Data lives in a **self-hosted Supabase** (Postgres + pgvector + auth). The web app talks **only** to
the control plane; the control plane is the only path to the engine.

## 1. Prerequisites
- **Node ≥ 20** and **pnpm ≥ 9** (`corepack enable` picks up the pinned `pnpm@10.10.0`).
- **Docker** + **Docker Compose** (runs the engine and its data stores).
- A reachable **Supabase** instance (self-hosted or cloud) for control-plane data + auth.
- At least one **LLM provider key** (OpenAI or Anthropic) — pasted in the app after first boot, not
  required in a file.
- *(Optional)* a **Linux host** for the Strix web-app exploitation engine — see
  [`infra/strix/`](infra/strix/). Strix requires native Linux Docker; it does **not** run on Docker
  Desktop / WSL2-integration.

## 2. Clone & install
```bash
git clone <your-private-repo-url> redcell-platform
cd redcell-platform
corepack enable                 # use the pinned pnpm
pnpm install                    # installs every workspace package
```

## 3. Configure environment
Two env files, both gitignored — copy the examples and fill them in:
```bash
cp .env.example .env                        # control plane + web (root)
cp apps/engine/.env.example apps/engine/.env # engine (PentAGI)
```
In root **`.env`** set at minimum:
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `PGHOST` / `PGPORT` / `PGDATABASE` / `PGUSER` / `PGPASSWORD` (the same Supabase Postgres — used for
  migrations + RLS tests)
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GATEWAY_URL=http://localhost:8787`

> **LLM keys are NOT put in `.env`.** After the app is up, add them in **Global Settings → Providers &
> Router**; they're stored **encrypted** in Supabase (`llm_provider_keys`), never in the repo or the
> browser. The commented `.env` keys are only an optional first-boot fallback.

In **`apps/engine/.env`** set the database URL and at least one provider key (or let the control
plane's engine-key-sync manage it — see `ENGINE_SYNC_ENABLED` in root `.env`).

## 4. Database migrations
Apply the control-plane schema (tenancy, RLS, LLM settings, findings, etc.) to your Supabase Postgres:
```bash
pnpm db:migrate                 # runs apps/control-plane/db/migrations in order
```

## 5. Start the stack (three terminals)
```bash
# ── terminal 1: engine (PentAGI) + its data stores ──
cd apps/engine && docker compose up -d      # → https://localhost:8443

# ── terminal 2: control-plane gateway ──
pnpm --filter @redcell/control-plane serve   # → http://localhost:8787

# ── terminal 3: web console ──
pnpm --filter @redcell/web dev               # → http://localhost:3000
```
Open **http://localhost:3000**, sign in (Supabase auth), then add an LLM provider key in
**Global Settings → Providers & Router**. You're ready to create a Client → Engagement → Run.

### Optional engine stacks
```bash
cd apps/engine
docker compose -f docker-compose.yml -f docker-compose-observability.yml up -d  # + metrics/logs/traces
docker compose -f docker-compose.yml -f docker-compose-langfuse.yml up -d       # + LLM analytics
docker compose -f docker-compose.yml -f docker-compose-graphiti.yml up -d       # + Neo4j knowledge graph
```

## 6. Quality gates
```bash
pnpm lint            # prettier across all packages
pnpm typecheck       # tsc --noEmit across all packages
pnpm test            # vitest across all packages (control-plane + web + packages)
pnpm --filter @redcell/web test:e2e   # Playwright end-to-end (web)
pnpm --filter @redcell/control-plane llm:validate   # live provider-key validation
```

## Stopping everything
```bash
cd apps/engine && docker compose down   # engine + stores
# stop the gateway / web dev servers with Ctrl-C in their terminals
```

## Troubleshooting
- **Port already in use (3000 / 8787 / 8443):** a previous dev server or container is still running —
  stop it, or `docker compose down` in `apps/engine`.
- **Runs stuck in `running`:** the gateway ships a startup reaper + detach-stop safeguard; restarting
  `@redcell/control-plane serve` reaps orphaned runs.
- **Engine won't pick up a new key:** enable `ENGINE_SYNC_ENABLED=true` in root `.env` (rewrites the
  engine `.env` and recreates the `pentagi` container), or restart the engine compose manually.

---

## ⚠️ Before selling
Read **`docs/LICENSING.md`**: verify PentAGI's bundled EULA + full dependency tree are resale-clean
(lawyer review), and keep the CI license gate green. Authorized-testing use only.
