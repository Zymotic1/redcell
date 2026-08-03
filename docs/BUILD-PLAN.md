# RedCell — Build Plan & Master Prompt

How to build a large application without drowning: **thin vertical slices, each shippable and tested,
sequenced so trust comes before autonomy.** Do not try to build it in one pass. Each milestone below
is a self-contained unit of work with its own prompt and acceptance tests; you do not start the next
until the current one's tests are green.

---

## 1. Development principles (the approach)

1. **Walking skeleton first.** Milestone 1 is the thinnest end-to-end slice that touches every layer
   (auth → create engagement → authorize → run one tool in the sandbox → see result). Breadth comes
   after the spine works.
2. **Trust before autonomy.** Build the Authorization/Scope Engine + hardened sandbox *before* wiring
   an autonomous agent loose. Never the reverse.
3. **Vertical slices, not horizontal layers.** Each milestone delivers a usable capability end-to-end
   (DB → API → UI), not "all the backend, then all the frontend."
4. **Contract-first.** Freeze the data model + GraphQL/REST schema early (Milestone 0) so web and
   backend proceed in parallel against a stable contract.
5. **Reuse discipline (non-negotiable).** Follow `REUSE-MAP.md`: agentic capability = reuse PentAGI;
   everything else = your custom layer. Every new feature gets a row in that map. The custom layers
   *constrain and drive* the engine; they never fork its core.
6. **Every increment is demoable and tested.** If it can't be demoed and doesn't have passing tests,
   the milestone isn't done.
7. **Feature-flag the unfinished.** Merge to main behind flags; keep main deployable at all times.

---

## 2. One-time setup (Milestone 0)

- **Monorepo:** pnpm workspaces (`apps/web`, `packages/design-system`) + Go modules
  (`apps/control-plane`, `apps/engine` fork). Match the tree in root `CLAUDE.md`.
- **CI from commit #1:** lint + typecheck + unit tests + **SBOM/license gate** (Syft+Grype or FOSSA)
  + build. The license gate must **fail the build on a non-MIT/Apache/BSD dependency** — write a test
  that proves it fails on a planted GPL import (see `LICENSING.md`).
- **Design system:** port the prototype's tokens and core components into `packages/design-system`
  (`AuthorizationBadge`, `SeverityChip`, `StatusPill`, `InheritableSetting`, app shell, `StagingAlert`,
  `SessionConsole`, wizard stepper). Storybook + component tests. This is the visual contract.
- **Contract:** author the GraphQL schema + Postgres data model (Organization, Client, Engagement,
  Scope, Authorization, Run, Finding, Report, ComplianceProfile, Connection, AuditEvent) with RLS.
- **Fork PentAGI:** clone into `apps/engine`, add `upstream` remote, confirm it runs in Docker
  Compose, apply the license scan to its full dependency tree (largest risk surface).

**Acceptance:** CI green; license gate demonstrably blocks a GPL import; Storybook renders the core
components in light + dark; `docker compose up` starts the forked engine + Postgres + web shell.

---

## 3. Testing architecture (how each increment is verified)

| Layer | Tooling | What it proves |
|-------|---------|----------------|
| Unit | Go `testing` / Vitest | pure logic (policy engine, compiler, RBAC) |
| Component | Storybook + Testing Library | design-system + screens render/behave, both themes |
| Integration | testcontainers (Postgres/Neo4j/Redis) | API + DB with **RLS tenant-isolation tests** |
| Contract | schema snapshot / Pact | web ↔ control-plane ↔ engine stay compatible |
| E2E | Playwright | full user flows against the running stack |
| **Security** | custom harness | **sandbox-escape**, **egress-as-scope block**, authz denial, secret redaction |
| Load/cost | k6 + token meter | per-tenant budget enforcement, metering accuracy |

**Rule:** each milestone ships with the security tests relevant to what it added. A milestone that
touches scope/sandbox is not done until an out-of-scope egress attempt is *proven blocked* by a test.

---

## 4. Milestones (build in this order)

Each milestone: **Goal · Build · Reuse/Custom · Acceptance tests · Demo.**

### M1 — Trust spine (no agent yet)
- **Goal:** prove the cage before putting anything autonomous in it.
- **Build:** AuthN + org/tenancy + RBAC (WorkOS/Auth0); engagement CRUD; Scope & Authorization
  (signed-auth gate); one hardened sandbox (gVisor/Firecracker) that runs `nmap`/`nuclei` against an
  in-scope target with **egress = scope** enforced at the network layer. Web: login, engagement list,
  scope/authorization screens.
- **Reuse/Custom:** 🛠️ all custom (this is the moat PentAGI lacks).
- **Acceptance:** RLS isolation test (tenant A cannot read tenant B); "no run without valid signed
  authorization" enforced in API (not just UI); **security test: out-of-scope packet blocked**; E2E
  create-engagement → authorize.

### M2 — Agentic vertical slice (fork wired in)
- **Goal:** first autonomous run, fully governed.
- **Build:** dispatch a PentAGI recon agent **through the control plane** with constrained context
  (scope ∩ budget); live run stream in web (reuse PentAGI's stream transport, RedCell IA); one HITL
  gate; findings persisted; a basic PDF report.
- **Reuse/Custom:** ♻️ engine/agents/stream; 🛠️ constrained dispatch + governance + UI.
- **Acceptance:** run obeys scope (test: agent cannot target out-of-scope host); HITL gate blocks a
  gated action until approved; findings written tenant-scoped; E2E run → finding → report.

### M3 — Compliance engine + report studio
- **Build:** Compliance Profile Engine (objectives → **compiled agent instruction** → report format);
  4-audience report studio; retest/delta; custom-profile ingestion with **mandatory human review**.
- **Reuse/Custom:** 🛠️ engine + studio (over ♻️ PentAGI report generation).
- **Acceptance:** unit test — a profile compiles to the expected instruction + report template;
  custom-profile objectives cannot be used until approved; PCI report emits the mandated §6 sections.

### M4 — Post-exploitation + Sessions (operator takeover)
- **Build:** bounded post-ex framework; Sessions layer brokering **Metasploit (BSD) first**, then
  Mythic; **Sliver isolated behind gRPC**. Interactive operator console.
- **Reuse/Custom:** ♻️ C2 frameworks; 🛠️ Sessions abstraction + governance.
- **Acceptance:** session broker returns a session; **every operator command is scope-checked and
  audited**; persistence stays gated/off; Sliver runs only as an out-of-process service (test: no GPL
  symbols linked into the core binary).

### M5 — Connectivity + cloud
- **Build:** RedCell Connector (outbound WireGuard+mTLS reverse tunnel, one-line enroll); cloud IAM
  connectors (AWS role+ExternalID / Azure WIF / GCP SA); cloud config tools.
- **Acceptance:** connector enrolls outbound-only (no inbound port); **egress-as-scope enforced at the
  connector**; cloud grant is read/least-privilege; E2E internal-target run through a connector.

### M6 — Autonomy/HITL policy + continuous testing + attack path
- **Build:** Autonomy levels + checkpoint policy engine (mandatory floor never lowers); scheduler for
  scheduled/continuous engagements + retest; attack-path assembly from the knowledge graph.
- **Acceptance:** policy test — floor checkpoints block at every autonomy level; scheduler triggers a
  run on cadence + on significant change; attack-path graph assembles from run evidence.

### M7 — Commercial hardening
- **Build:** Stripe billing + usage metering; enterprise SSO/SCIM; white-label; deployment modes
  (multi-tenant SaaS + self-hosted/BYO-VPC/air-gap with private models); SOC 2 controls; observability
  dashboards.
- **Acceptance:** metering matches actual token/hour usage; self-hosted deploy runs with private
  models and **zero external egress in air-gap mode**; independent pen-test of the platform itself.

---

## 5. Master build prompt

> Paste this to start a build session (e.g. in Claude Code at the repo root). It drives **one
> milestone at a time**.

```
You are building RedCell, a commercial agentic offensive-security SaaS, from the design in this repo.

BEFORE CODING, read: CLAUDE.md (root), docs/ARCHITECTURE.md, docs/UI-UX-DESIGN.md,
docs/REUSE-MAP.md, docs/BUILD-PLAN.md, and the CLAUDE.md of the app you'll touch.

RULES (non-negotiable):
- Reuse discipline: agentic capability = reuse the forked PentAGI engine or another permissive
  framework; everything else = our custom layer. Custom layers CONSTRAIN AND DRIVE the engine, never
  fork its core. Add a row to docs/REUSE-MAP.md for anything new.
- Trust before autonomy. Never let an agent act outside a signed authorization or the scoped sandbox.
- Vertical slice: deliver DB → API → UI for the milestone, not a horizontal layer.
- License gate: only MIT/Apache/BSD in the resale path; keep the CI SBOM/license check green.
- Every milestone ships with tests (see docs/BUILD-PLAN.md §3), including the security tests relevant
  to what it added, and must be demoable.

TASK: Implement milestone <M#> from docs/BUILD-PLAN.md.
1. Restate the milestone goal + acceptance tests, and list the files you will create/change.
2. Implement it in a feature branch, behind a flag if it touches unfinished areas.
3. Write the tests that prove the acceptance criteria (unit + integration + the required security test).
4. Run the full test suite + license gate; do not report done until green.
5. Summarize: what was built, reuse-vs-custom, how to demo it, and REUSE-MAP.md updates.

STOP at the milestone boundary. Do not begin the next milestone.
```

### Per-milestone kickoff (fill in)
```
Implement milestone <M#>: <name>.
Scope it to only its acceptance tests in docs/BUILD-PLAN.md §4. Confirm the plan and the file list
with me before writing code. Keep main deployable.
```

---

## 6. Working cadence

- **One milestone per branch → PR → CI must pass (tests + license gate) → demo → merge.**
- Keep `main` deployable; ship to a **staging** environment each merge; feature-flag anything partial.
- Re-pull PentAGI `upstream` between milestones and keep the fork diff small (fork discipline).
- Revisit `REUSE-MAP.md` at every PR — it is the guardrail against scope creep into rebuilding the engine.
- Independent security review before M7 ships (you are selling an offensive tool; your own posture is
  a sales asset).
