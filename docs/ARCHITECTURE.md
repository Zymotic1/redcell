# RedCell — Architecture

Condensed system architecture. Companion to the visual blueprint; the authoritative build guidance
lives in each app's `CLAUDE.md`.

## Strategy in one line
**Fork PentAGI (MIT) as the engine; build the business layer (tenancy, authorization, compliance,
billing) and an engagement-based UX around it.** Own the moat; don't rebuild the plumbing.

## Tiers (request flows top→bottom)
```
Frontend      apps/web — engagement-based React/TS console (no chat-first surface)
   │ GraphQL / WSS
Control plane apps/control-plane — auth, tenancy, RBAC, Authorization&Scope Engine,
   │            Compliance Profile Engine, billing, integrations  ← YOUR MOAT
   │ constrained dispatch (scope ∩ profile ∩ budget)
Engine        apps/engine — forked PentAGI: multi-agent flows, NL planner, LLM router,
   │            Smart Container tools, Graphiti/Neo4j KB, reports
   │ tool calls
Execution     infra — gVisor/Firecracker sandbox, ephemeral, egress = scope
   │
Data          Postgres+pgvector (RLS) · Neo4j · Redis · MinIO · immutable audit log
Cross-cutting Langfuse · OpenTelemetry · Grafana · Vault/KMS · WorkOS/Auth0 · Stripe
```

## The moat (what PentAGI lacks and we build)
1. **Authorization & Scope Engine** — no run without valid signed authorization; scope enforced in
   policy *and* at sandbox egress.
2. **Compliance Profile Engine** — versioned regulatory profiles reshape allowed tools, HITL gates,
   data handling, residency, and report format.
3. **Multi-tenancy & isolation** — `org_id` on every row (RLS), per-tenant sandboxes/KB/buckets.
4. **Billing & metering** — Stripe + per-tenant LLM/engagement-hour budgets.
5. **Engagement-based UX** — the product experience (see `UI-UX-DESIGN.md`).

## Key data flow: launching a run
1. Lead defines Scope + uploads signed Authorization + selects a Compliance Profile (engagement).
2. Operator creates a Run with a natural-language objective.
3. Control plane checks: valid authorization? within budget? computes constraints = scope ∩ profile ∩
   budget; writes an audit event.
4. Engine's planner decomposes the objective; orchestrator runs agents; tools execute **inside the
   egress-restricted sandbox**.
5. Gated action classes call back to the control plane for HITL approval.
6. Findings normalize into the engagement; report drafts; everything audited.

See `docs/UI-UX-DESIGN.md` for how each step surfaces in the UI, and the per-app `CLAUDE.md` files for
implementation rules.
