# RedCell — Reuse Traceability Map

The discipline in one line: **anything *agentic* is reused (PentAGI, or other proven frameworks);
anything *else* is the trust / tenancy / UX layer PentAGI does not ship.** No feature rebuilds
PentAGI's core. This doc is the audit trail — update it whenever a feature is added so "did we stray?"
stays answerable.

## Legend
- ♻️ **Reuse** — PentAGI or another framework provides the capability; we wrap/present it.
- 🛠️ **Custom** — our original code (the moat PentAGI lacks).
- 🔌 **Extend** — reused core, extended by us through a seam (not a rewrite).

## Traceability

| Capability | Source | Class |
|---|---|---|
| Multi-agent roster, orchestrator, Flow→Task→SubTask→Action | PentAGI | ♻️ |
| Web-app specialist graph (mapper→injection→**validator**→reporter) | Strix (Apache-2.0) — candidate engine | ♻️ (pending bake-off, see `ENGINE-EVALUATION.md`) |
| Pluggable-engine interface (select agent graph per engagement type) | — | 🛠️🔌 |
| "Prove-before-report" validator step (any graph must include it) | Strix pattern, reused | ♻️🔌 |
| Natural-language mission → planner → steps | PentAGI | ♻️ |
| Autonomous tool selection & containers (Smart Container Mgmt) | PentAGI | ♻️ |
| Host discovery (nmap/masscan/subfinder) | PentAGI Researcher + SCM | ♻️ |
| LLM router — cloud APIs + local (Ollama/LM Studio/vLLM) | PentAGI router (+LiteLLM) | ♻️ |
| Knowledge graph; attack-path assembly | PentAGI Graphiti/Neo4j | ♻️ |
| Reports (Markdown/PDF) content generation | PentAGI reporter | ♻️🔌 |
| Observability (Langfuse, OpenTelemetry) | PentAGI | ♻️ |
| HITL interrupt (Ctrl-C) + Adviser supervision | PentAGI | ♻️ |
| Interactive C2 / operator takeover (Sessions) | Metasploit / Sliver / Mythic | ♻️ (other frameworks) |
| Remote execution to customer networks (connectors) | our infra wrapping PentAGI exec | 🔌 |
| Cloud testing (AWS/Azure/GCP) via IAM delegation | prowler/scoutsuite + our connectors | 🔌 |
| **Engagement model, New-Engagement wizard, New Run (inherit-only)** | — | 🛠️ |
| **Authorization & Scope Engine** (signed RoE, egress-as-scope) | — | 🛠️ |
| **Compliance Profile Engine** (objectives → compiled agent instructions → report format) | — | 🛠️ |
| **Autonomy & HITL policy** (levels + checkpoint map) | policy over PentAGI's interrupt/Adviser | 🛠️🔌 |
| **Multi-tenancy, RBAC, SSO, billing, Connections** | — | 🛠️ |
| **Report studio** (4 audiences, retest, regulatory) — UX + templating | — | 🛠️ (over reused report gen) |
| **Staging Alert**, attack-path graph, continuous cadence, Linear UX | — | 🛠️ |

## Implemented so far (M0 + M1 trust spine)

| Capability | Source | Class | Where |
|---|---|---|---|
| Control-plane data layer + AuthN (GoTrue) + tenancy | self-hosted **Supabase** (Postgres/RLS) | ♻️ (infra) | `apps/control-plane/db` |
| Multi-tenant domain schema (org_id on every row) + RLS policies | — | 🛠️ | `db/migrations/0001_core_domain.sql` |
| Tenant self-provisioning (`bootstrap_org` SECURITY DEFINER RPC) | — | 🛠️ | `db/migrations/0002_bootstrap_org.sql` |
| RLS tenant-isolation + live auth/onboarding E2E tests | — | 🛠️ | `apps/control-plane/test` |
| Deployment-mode abstraction (SaaS vs self-hosted, feature flags) | — | 🛠️ | `packages/config` |
| Design system: 3-tier tokens (light/dark), trust-signal components | — | 🛠️ (ported from prototype) | `packages/design-system` |
| Web console: landing, GoTrue login/signup, onboarding, auth-guarded shell | — | 🛠️ | `apps/web` |
| Engagement-first IA + engagement/client CRUD (live data, no mock) | — | 🛠️ | `apps/web/src/pages` |
| Authorization/Scope policy engine (scope match, auth validity, dispatch gate) | — | 🛠️ | `packages/policy` |
| DB-enforced run-dispatch gate (trigger: no run without signed auth + scope) | — | 🛠️ | `db/migrations/0003` |
| Orchestration gateway (web→control-plane; JWT auth + org context) | — | 🛠️ | `apps/control-plane/src/server.ts` |
| LLM **configuration/governance** (provider/model, public vs private, per-tenant) | — | 🛠️ | `packages/llm` + `db/migrations/0004` |
| LLM **router for business-layer tasks** (report/compliance drafting) | over Anthropic SDK + OpenAI-compatible | 🛠️🔌 | `apps/control-plane/src/llm` |
| **Agentic engine — multi-agent flows, Docker smart-containers, LLM router** | **PentAGI (forked MIT source, running)** | ♻️ | `apps/engine` (fork) |
| Engine bridge (compiled mission → `createFlow`; logs → activity/findings) | — | 🛠️🔌 | `apps/control-plane/src/engine` + `src/runs/pentagi.ts` |
| Interim recon/session executors | our bounded tools | 🛠️ (fallback behind `ENGINE_MODE`, being retired) | `src/runs`, `src/sessions` |
| Secret resolver (keys in env→secret-manager, never in DB/browser) | — | 🛠️ | `packages/llm/src/secrets.ts` |
| Governed run **dispatch** (gate → create → execute) via the gateway | — | 🛠️ | `apps/control-plane/src/server.ts` `/api/runs` |
| **Interim recon executor** (scope-gated nmap + HTTP + LLM triage → findings) | over nmap + LLM router | 🛠️🔌 | `apps/control-plane/src/runs` |
| Multi-agent recon/exploit **autonomy** (Flow→Task→Action) | PentAGI (drop-in for the interim executor) | ♻️ | `apps/engine` (pending fork) |
| Run workspace UI (activity stream + findings feed, live-polled) | — | 🛠️ | `apps/web/src/pages/RunWorkspacePage.tsx` |
| **HITL gate** (exploit-class action pauses run → inline approval card → resume) | policy over interrupt pattern | 🛠️ | `src/runs/executor.ts` + `/api/runs/:id/gate` |
| Real gated exploit probe (SQLi auth-bypass on Juice Shop, post-approval) | — | 🛠️ | `src/runs/executor.ts` |
| Basic report (LLM-drafted exec summary + severity roll-up + findings) | over LLM router | 🛠️🔌 | `src/reports/generate.ts` + `ReportPage.tsx` |
| **Sessions governor** (every operator command scope-checked + tool-class + persistence-off + HITL) | — | 🛠️ | `packages/sessions` |
| Bounded post-ex module catalog (recon/cred/postex; persistence hard-gated) | — | 🛠️ | `packages/sessions/src/catalog.ts` |
| Session brokers (interface + bounded-local real NSE) | over nmap | 🛠️🔌 | `src/sessions/brokers.ts` |
| C2 brokering — Metasploit (BSD) / Sliver (GPL) / Mythic, out-of-process | frameworks (external) | ♻️ | `src/sessions/brokers.ts` (adapters) |
| GPL license boundary (Sliver never linked; out-of-process gRPC only) | — | 🛠️ | `test/license-boundary.test.ts` |
| Operator console UI (governed terminal, HITL card, MANUAL CONTROL) | — | 🛠️ | `apps/web/src/pages/SessionsPage.tsx` |
| **Compliance Profile Engine** (profile → objectives + constraints + instruction + report) | — | 🛠️ | `packages/compliance` |
| Instruction Compiler (objectives ∩ scope ∩ RoE ∩ budget → agent system prompt) | — | 🛠️ | `packages/compliance/src/compile.ts` |
| Starter profile library (PCI DSS §6, HIPAA, NIST 800-115, PTES) | authored to source guidance | 🛠️ | `packages/compliance/src/profiles.ts` |
| Custom-profile human-review gate (unapproved objectives cannot compile) | — | 🛠️ | `compile.ts` + `/api/compliance/profiles/:id/approve` |
| Profile compilation wired into runs (constrains tool classes, feeds triage, audited) | — | 🛠️🔌 | `src/runs/executor.ts` + `src/compliance/store.ts` |
| Compliance-shaped report (mandated sections per template, redaction) | over LLM router | 🛠️🔌 | `src/reports/generate.ts` |
| Report studio + compliance library + compiled-instruction viewer (UI) | — | 🛠️ | `apps/web/src/pages` (Compliance/Report panels) |

> **Interim executor note:** `apps/control-plane/src/runs` is a *bootstrap* recon adapter that proves
> the governed pipeline end-to-end with real tools today (real nmap + HTTP against authorized in-scope
> targets, LLM-triaged into real findings — no mocks). The forked **PentAGI** multi-agent engine
> (`apps/engine`) is the planned drop-in that replaces/augments it for richer autonomy; the gateway
> dispatch contract + scope/authorization gate stay the same, so swapping the executor for the engine
> is a backend change behind the same API.

> Note: the plan named Go + WorkOS/Auth0 for the control plane; on this stack we use **Supabase**
> (Postgres/RLS/GoTrue) as the data+auth layer with policy engines in TypeScript. Same moat
> (tenancy, RLS, authorization), fewer moving parts, and it satisfies the self-host requirement
> (a client runs their own Supabase). The Go PentAGI engine still arrives at M2 as its container.

## The two things to keep honest
1. **Sessions/C2 is *additional* framework reuse**, not a PentAGI feature — justified because it reuses
   Metasploit/Sliver/Mythic rather than building an implant. Still "reuse frameworks, custom interface."
2. **Connectors/cloud extend** PentAGI's local Docker execution to remote networks/clouds. An infra
   wrapper around the reused execution, not a reimplementation of it.

## The compile boundary (why the custom layers don't fork the engine)
Our custom engines don't replace PentAGI — they **constrain and drive** it:
`ComplianceProfile + Scope + RoE + Autonomy policy → compiled agent instruction → PentAGI runs it.`
The moat sits *around* the engine (inputs it obeys, outputs we present), never inside it — which is
what keeps the fork mergeable with upstream (see `apps/engine/CLAUDE.md` fork discipline).
