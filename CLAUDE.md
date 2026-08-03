# RedCell — Agentic Offensive-Security Platform

> **`RedCell` is a placeholder codename.** Replace it everywhere with your real brand before launch
> (see `packages/design-system/CLAUDE.md` for the white-label token that makes this a one-line change).

RedCell is a **commercial, multi-tenant SaaS** that lets a penetration-testing firm run autonomous
AI agents against **authorized** targets. It is built by **forking the MIT-licensed PentAGI engine**
and wrapping it in the layers PentAGI does not ship: multi-tenancy, authorization & scope
enforcement, regulatory configurability, hardened sandboxing, billing, enterprise auth, and — most
visibly — a **project/engagement-based product experience** instead of a chat tool.

This file is the map. Each app/package has its own `CLAUDE.md` with the detail for that area.

---

## The two rules that shape everything

1. **Fork the engine, own the business layer.** Do not rebuild agents, flows, tool-running, the LLM
   router, the knowledge graph, or reporting — PentAGI already does those well. Spend original
   engineering only on tenancy, authorization, compliance, billing, and the UX. See
   `docs/ARCHITECTURE.md` and `apps/engine/CLAUDE.md`.

2. **Engagement-first, never chat-first.** A pentest firm thinks in *clients* and *engagements*, not
   conversations. The product's spine is a project workspace; the agentic "chat" is one panel inside
   a run, not the top-level surface. This is non-negotiable and detailed in `docs/UI-UX-DESIGN.md`.
   If a screen makes the user feel like they opened ChatGPT, it is wrong.

---

## Core mental model & terminology (use these exact nouns everywhere — UI, DB, API)

```
Organization (tenant = the pentest firm)
  └─ Client            a company the firm tests for
       └─ Engagement   a scoped, time-boxed test  ← THIS is the "project" the user organizes around
            ├─ Scope & Authorization   in-scope targets, signed RoE, compliance profile
            ├─ Runs                    agentic sessions against the scope (PentAGI flows live here)
            ├─ Findings                normalized vulnerabilities with evidence
            ├─ Report                  branded, compliance-shaped deliverable
            └─ Activity                immutable audit trail
```

- **Engagement** is the industry term for a scoped pentest project; treat "Project" and "Engagement"
  as synonyms and prefer **Engagement** in code and UI.
- Everything a user does happens *inside an Engagement* except org administration and cross-engagement
  views (portfolio dashboard, findings library, global settings).

---

## Monorepo layout

| Path | What it is | License stance | Read |
|------|-----------|----------------|------|
| `apps/web/` | React/TS console — the engagement-based UI | Your code | `apps/web/CLAUDE.md` |
| `apps/control-plane/` | Business layer: auth, tenancy, RBAC, Authorization/Scope Engine, Compliance Engine, billing | Your code (the moat) | `apps/control-plane/CLAUDE.md` |
| `apps/engine/` | **Forked PentAGI** — agents, flows, tools, LLM router, KB, reports | MIT (upstream) + overlays | `apps/engine/CLAUDE.md` |
| `packages/design-system/` | Tokens, components, theming, white-label | Your code | `packages/design-system/CLAUDE.md` |
| `infra/` | Sandbox hardening, deployment, data stores, observability | Your code | `infra/CLAUDE.md` |
| `docs/` | Architecture, UX spec, licensing, compliance | — | `docs/CLAUDE.md` |

---

## Tech stack (inherited + added)

- **Engine (inherited from PentAGI):** Go backend, GraphQL + REST, multi-agent orchestrator,
  Docker "Smart Container Management", 10+ provider LLM router, Graphiti/Neo4j knowledge graph,
  Postgres + pgvector, Redis, MinIO, Langfuse + OpenTelemetry.
- **Web (yours):** React + TypeScript (reuse PentAGI's console codebase, restructured), Vite,
  TanStack Query + Router, the `@redcell/design-system` package.
- **Control plane (yours):** Go service (co-located with the engine, or a thin service in front),
  owning identity, tenancy, and the two policy engines.
- **Infra (yours):** gVisor/Firecracker sandbox under the engine's containers, Docker Compose for
  dev, Kubernetes for prod, WorkOS/Auth0 for SSO, Stripe for billing.

---

## Cross-cutting conventions

- **Security is the product.** Every active action is checked against a signed engagement scope
  *and* enforced at the sandbox network layer (out-of-scope egress is physically impossible). Never
  weaken this for convenience. See `apps/control-plane/CLAUDE.md` → Authorization & Scope Engine.
- **Multi-tenant by default.** Every row carries `org_id`; every query is tenant-scoped
  (Postgres RLS). There is no "global" data path that bypasses tenancy.
- **License gate in CI.** An SBOM + license scanner (Syft/Grype or FOSSA) fails the build on any
  non-MIT/Apache/BSD dependency entering the resale path. See `docs/LICENSING.md`.
- **No secrets in the repo.** API keys, provider credentials, and tenant secrets live in the secret
  manager (`infra/CLAUDE.md`), never in code or `.env` committed files.
- **Naming:** `snake_case` in DB and Go, `camelCase` in TS, `kebab-case` for files and routes.
  Domain nouns are always the ones in the mental model above — no "conversation", "chat", or
  "session" as a top-level concept.
- **Accessibility & theming:** every UI ships light + dark and meets WCAG AA. See the design system.

---

## Working in this repo (intended commands — fill in as code lands)

```bash
# dev (whole stack)
docker compose up            # engine + data stores + control plane
pnpm --filter web dev        # web console

# quality gates
pnpm lint && pnpm test
make license-check           # SBOM + allowed-license enforcement (must pass to merge)
```

## Where to start reading
1. `docs/ARCHITECTURE.md` — how the pieces fit and where the moat is.
2. `docs/UI-UX-DESIGN.md` — the engagement-based experience (the heart of this build).
3. The `CLAUDE.md` for whichever app you're touching.
