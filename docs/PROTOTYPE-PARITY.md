# Prototype‑Parity Gap Analysis & Plan

> Source of truth: `docs/prototype/console.html` (the designed product) vs. the current build
> (`apps/web`, `apps/control-plane`, `packages/*`, `apps/engine`). Produced by a full three‑way
> inventory (prototype ✕ web ✕ backend). This is the roadmap from "barebones" to full prototype
> function. Legend: ✅ done · 🟡 partial · 🔴 missing · 🗑️ deviation/cleanup.

## 0. Executive read (unbiased)

The build is **further along than it looks**: nearly every engagement *workflow* is real and wired to
Supabase/the gateway (portfolio, clients, engagements, scope+auth, discovery, runs, run workspace,
operator sessions, reports, compliance, LLM settings, auth). The "barebones" perception comes from
three real things:

1. **Information density.** Each screen renders the *minimum* — the prototype's KPIs-with-context,
   cards, tables, mini‑bars, attack‑paths, and boards were not carried over. This is mostly frontend.
2. **Genuinely missing surfaces.** Findings Library, the per‑engagement Findings **triage board**,
   **Team**, **Activity** (audit view), **Agents & Tools**, the **6‑step New‑Engagement wizard**, and
   **10 of 12 Global Settings panels** do not exist.
3. **Depth vs. demo.** Some prototype promises are demo‑scripted (staging alert, live Meterpreter
   shells, "cage enforced at network layer"). The real mechanisms behind them are partial or stubbed.

Per the **no‑mock‑data rule**, "parity" means *the screens exist and work against live data*, **not**
that they show the prototype's fictional Atlas‑Fintech content.

## 1. Reuse map (broadened per your clarification: don't rebuild what exists cleanly)

| Capability | Reuse (don't build) | Current state |
|---|---|---|
| Agentic pentest engine (network/multi‑domain) | **PentAGI** (MIT, forked → `apps/engine`) | ✅ integrated; default path behind `ENGINE_MODE=pentagi` |
| Web‑app specialist agent graph | **Strix** (Apache‑2.0) — mapper→injection→**validator**→reporter | 🔴 named in prototype "Agent Engines", not integrated |
| Network discovery | **nmap** (+ masscan, subfinder/amass for methods) | ✅ nmap wired; other methods 🔴 |
| Vuln scanning / injection | **nuclei, sqlmap** (inside engine containers) | 🟡 via PentAGI; not surfaced as a tool catalog |
| C2 / post‑exploitation | **Metasploit** (msfrpcd), **Sliver** (gRPC, GPL‑isolated), **Mythic** (GraphQL) | 🔴 brokers are stubs; only local nmap‑NSE broker runs |
| LLM routing across many providers | **LiteLLM** (OpenAI‑compatible router — prototype says so explicitly) | 🟡 hand‑rolled `@redcell/llm` (3 providers only) |
| Credentials vault (authenticated scans) | **OpenBao/Vault** or **Supabase Vault** | 🔴 not built |
| Enterprise SSO/SCIM | **WorkOS** (or Auth0) | 🔴 Supabase GoTrue JWT only |
| Billing & metering | **Stripe** | 🔴 not built (only a `billing` feature flag) |
| Outbound connector (reach customer nets) | **WireGuard** reverse tunnel | 🟡 `@redcell/connectivity` logic written, wired to nothing |
| Sandbox egress cage | **gVisor/Firecracker** + nftables allowlist | 🔴 software scope‑check only (see §5) |
| Cloud posture | **Prowler / ScoutSuite** | 🔴 not built |

## 2. Gap analysis — Firm‑level views

| Surface | Prototype | Current | Gap |
|---|---|---|---|
| Dashboard / Portfolio | KPIs *with context* + LLM‑spend meter, "needs attention", "latest findings" | ✅ rebuilt to match (real data) | 🟡 LLM‑spend meter needs a metering source (§B9) |
| Engagements list | Table: Engagement·Client·Status·**Scope**·**Findings mini‑bars**·**Lead**·**Due** | 🟡 link list w/ status pill only | 🔴 no table, no scope/findings/lead/due columns, no `DataTable` |
| **New engagement** | **6‑step wizard** (Basics→Scope→Auth→Compliance→Engine→Review) | 🟡 name+client form only | 🔴 wizard missing (all backing endpoints exist) |
| Clients | Card grid w/ industry, active‑engagements, open‑criticals, default profile; **client detail** | 🟡 name list + add form | 🔴 no metrics, no `/clients/:id` detail |
| **Findings Library** | Global searchable table (Sev·CVSS·Engagement·Client·Status·First‑seen) + trend insight | 🔴 empty‑state stub | 🔴 whole surface + backend list/search endpoint |
| **Agents & Tools** | Agent roster, multi‑agent graphs (REUSED badges), tool catalog w/ risk gates | 🔴 route not present | 🔴 whole surface |
| Global Settings | 12 panels (see §4) | 🟡 2 panels (LLM, Compliance) inline, no nav | 🔴 10 panels + `/settings/*` nesting |

## 3. Gap analysis — Engagement sub‑views

Sub‑nav today: **Overview · Scope & Authorization · Runs · Sessions · Report**. Prototype adds
**Findings · Team · Activity · Settings** (9 tabs total).

| Sub‑view | Prototype | Current | Gap |
|---|---|---|---|
| Overview | Run activity, findings roll‑up, report‑readiness meter, scope summary, **attack‑path graph**, cadence | 🟡 readiness card only | 🔴 activity/findings/attack‑path/cadence sections |
| Scope & Authorization | + asset groups, scan depth/tags, **CSV/Nmap import**, discovery *methods*, **Credentials vault**, RoE detail, **compiled‑prompt viewer**, test‑objectives | 🟡 targets + discovery + auth + compliance panel | 🔴 asset groups, credentials vault, RoE metadata, import, discovery methods |
| Runs | Table: Objective·Status·**Model·Duration·Findings** | 🟡 link list + dispatch | 🔴 model/duration/findings columns |
| Run workspace | 3‑col: **Task tree** · reasoning stream · scope+**egress‑guard**+findings feed; **Post‑ex framework** (7 steps); **Staging Alert** | 🟡 stream + findings feed + HITL card + operator input | 🔴 task tree, egress‑guard panel, post‑ex framework, staging alert |
| Sessions | Live shells (Meterpreter/Sliver/Mythic), sub‑tabs shell/modules/**Files**/**Loot** | 🟡 operator console + module catalog (local broker only) | 🔴 real C2 brokers, Files, Loot |
| **Findings** (triage) | **5‑column Kanban** (Triage→Confirmed→Reported→Remediated→Accepted) | 🔴 no tab | 🔴 whole board + status transitions |
| **Report** | **Report studio**: 4 audiences + export (PDF/DOCX/Jira/portal), crosswalk, attestation, retest before/after | 🟡 single report + print PDF | 🔴 4 audiences, crosswalk, attestation, retest |
| **Team** | Firm members on engagement + client stakeholders (read‑only portal) | 🔴 no tab | 🔴 whole surface |
| **Activity** | Immutable audit log (data exists in `audit_events`) | 🔴 no tab | 🔴 view only (backend has data) |
| **Settings** | Per‑engagement **inheritance** (`InheritableSetting`: override/reset) | 🔴 no tab | 🔴 whole surface + component |

## 4. Gap analysis — Global Settings (12 panels)

| Panel | Current | Gap / reuse |
|---|---|---|
| Providers & Router | 🟡 `LlmSettingsPanel` (single default) | 🔴 per‑agent routing table, add‑provider; reuse **LiteLLM** for breadth |
| Agent Engines | 🔴 | 🔴 PentAGI+**Strix** adapter, engine‑routing‑by‑type |
| Deployment | 🟡 read‑only info card | 🟡 mode cards, residency, air‑gap toggle |
| C2 & Post‑Ex | 🔴 | 🔴 enable/disable + wire **MSF/Sliver/Mythic** |
| Connections | 🔴 | 🔴 wire `@redcell/connectivity` + `connections` table |
| Autonomy & HITL | 🔴 | 🔴 autonomy levels + checkpoint matrix → run gating |
| Members & Roles | 🔴 | 🔴 membership CRUD UI (RLS + roles exist); reuse **WorkOS** for SSO/SCIM |
| Compliance Library | 🟡 `ComplianceSettingsPanel` (list + add starter + approve) | 🔴 detail views, **custom‑profile wizard**, +GDPR/SOC2/ISO/HIPAA‑full |
| Report Templates | 🔴 | 🔴 branded template manager |
| Integrations | 🔴 | 🔴 Jira/Slack/ServiceNow/SIEM webhook |
| Billing | 🔴 | 🔴 **Stripe** subscriptions + usage metering |
| Branding / White‑label | 🔴 (token exists) | 🟡 `org.brand` jsonb + design token → editor UI |

## 5. Honest risk callouts (must not gloss)

- **The "network‑layer cage" is not real yet.** Scope is enforced by *software* checks
  (`assertInScope`, policy engine) — good, but the prototype's "out‑of‑scope egress physically
  impossible" requires the gVisor/Firecracker + nftables allowlist in `infra/`, which is unbuilt.
  Until then, do not claim network‑layer enforcement in UI copy.
- **No live post‑ex shells.** MSF/Sliver brokers are stubs; the Sessions "take control of a returned
  Meterpreter session" flow cannot execute today. Needs real msfrpcd + Sliver services deployed.
- **Authorization "signature" is an HMAC attestation**, not PKI/RoE e‑signing. Fine as an integrity
  stamp; don't market it as cryptographic non‑repudiation.
- **Interim executor** (`runs/executor.ts`) does a *hardcoded* Juice‑Shop SQLi. It must be retired
  once PentAGI(+Strix) is the sole path, or it will diverge from real capability.
- **Go control‑plane** (per root `CLAUDE.md`) was built in **TypeScript/Fastify**. Recommendation:
  **keep TS, amend the doc.** Rewriting to Go is pure cost for no user value.

## 6. Deviations, renames & deletions (UX + code hygiene)

**Rename / relabel**
- Sidebar nav "Portfolio" item → keep H1 "Portfolio" but the nav label in the prototype is
  **"Dashboard"**; align the two (pick one; recommend nav="Dashboard", H1="Portfolio").
- Add **"Administration"** nav section for Global Settings (prototype groups it separately from "Firm").
- Engagement sub‑nav: add **Findings, Team, Activity, Settings** tabs.

**Delete / retire**
- 🗑️ `runs/executor.ts` interim executor + `runs/scan.ts` interim recon — once PentAGI is default.
- 🗑️ `db.ts` direct `pg.Pool` in request path (unused; keep only for migrations/tests).
- 🗑️ `mythic` in `BrokerKind` with no factory — either implement or remove from the type.
- 🗑️ Unused `runs.autonomy` / `runs.token_budget` columns — wire them (Autonomy panel / Billing) or drop.
- 🗑️ E2E test pollution — **already fixed** (global‑teardown; canonical CyberZec org).

**Design‑system components to build (spec'd, absent)** — `DataTable`, `Board` (Kanban), `SubNav`,
`PanelGroup`, `InheritableSetting`, `CommandPalette` (⌘K), packaged `Sidebar`. Building these once kills
most of the per‑screen inline‑style sprawl and delivers the density gap cheaply.

## 7. Phased implementation plan

Ordered by **user‑visible value ÷ effort**, dependencies first. Each item names the primary layer.

### Phase A — Close the perception gap (mostly frontend on existing backend) — ✅ COMPLETE (2026‑07‑22)
- **A1. DS parity kit** — ✅ `DataTable` + `Board` (Kanban) built + tokenized (`.rc-table`, `.rc-board`,
  `.rc-alog`, `.rc-attackpath`, `.rc-studio`, `.rc-wizsteps`). *(SubNav/PanelGroup/InheritableSetting/
  CommandPalette deferred to when their screens land — Engagement Settings tab + ⌘K.)*
- **A2. Findings surfaces** — ✅ `GET /api/findings` (org‑wide + engagement/client join) + `PATCH
  /api/findings/:id` (role‑gated, audited status transitions). **Findings Library** (search + severity
  filter + trend insight) and per‑engagement **triage board** (7‑column, status dropdowns). *(CVSS/CWE/KEV
  columns pending finding enrichment; `/clients/:id` detail still to build.)*
- **A3. Engagement sub‑nav** — ✅ **Activity** (renders `audit_events`) + **Team** (`GET /api/orgs/:id/
  members`, firm + client stakeholders) + **Findings** tab. *(Engagement **Settings** tab = `InheritableSetting`,
  deferred to Phase B alongside Global Settings.)*
- **A4. New‑Engagement 6‑step wizard** — ✅ Basics→Scope→Auth→Compliance→Engine/Cadence→Review; creates a
  draft at step 1, each step persists via existing endpoints. Migration 0007 added engagement `type`/
  `cadence`/`lead`.
- **A5. Overview + Run‑workspace density** — ✅ Overview: run activity, findings roll‑up, scope summary,
  **attack‑path from real findings**, cadence card. Run workspace: **task tree** (`GET /api/runs/:id/tasks`
  → `getFlowTasks`) + **egress‑guard** panel (blocked‑action count).
- **A6. Report studio** — ✅ 4 audience tabs (Senior Management / Customer / Regulatory / Technical);
  audience‑varied summary + sections; PCI **crosswalk** + **attestation** for the compliance audience; PDF
  via print. *(DOCX / Jira export + retest before‑after deferred.)*

**Verified:** 9/9 packages typecheck · web builds · 114 unit/integration tests pass · full browser E2E
passes (wizard‑based creation) · screenshots confirm prototype‑grade density on every surface, all wired
to live data.

### Phase B — Global Settings depth — ✅ MOSTLY COMPLETE (2026‑07‑22)
Nested Settings shell (`rc-setwrap` nav) + `org_settings` jsonb (migration 0008) + `GET/PUT
/api/orgs/:id/settings` (admin‑gated, audited). Panels:
- **B2. Agent Engines** — ✅ the **Conductor's admin surface**: installed engines from the
  `@redcell/orchestration` registry (license/kind/isolation badges, enable toggles, adapter‑pending),
  and a live **engine‑routing preview** (how the Conductor assigns each domain). See §Orchestration.
- **B3. Autonomy & HITL** — ✅ 3 autonomy levels + full checkpoint matrix with locked trust‑floors;
  persists to `org_settings`; the run dispatcher reads autonomy into gating.
- **B1. Providers & Router** — ✅ existing LLM panel (provider/model/validate). *(Per‑agent routing
  table + add‑provider + LiteLLM swap deferred.)*
- **B4. Members & Roles** — ✅ real roster (`GET /api/orgs/:id/members`) with roles. *(Role edit +
  SSO/SCIM deferred to Phase D.)*
- **B6. Deployment + Branding** — ✅ Deployment info panel; **Branding** white‑label editor (product
  name + accent, live `--accent` preview, persisted).
- **B5. Compliance Library** — 🟡 kept existing add‑starter + approve panel. *(Detail views +
  custom‑profile AI‑extraction wizard + GDPR/SOC2/ISO profiles deferred.)*
- **B2 Strix runtime integration** — 🔴 registry‑declared + routed, adapter pending (pairs with C1).

### Orchestration — the Conductor (docs/ORCHESTRATION.md) ✅
`@redcell/orchestration` (13 tests): capability registry, `selectEngine`/`planEngagement` (one owner
per task — engines **complement, never compete**; agents keep override autonomy), and the
**presentation normalizer** that enforces the "car rule" — operator surfaces (run activity, findings,
Activity log) show **capabilities, never tool/engine names**; raw detail stays in evidence/audit.
Wired into run dispatch (mission carries a tool‑free capability plan) and every operator view.

### Phase C — Deep capability & infra — ✅ SOFTWARE COMPLETE (2026‑07‑22)
See **docs/EVIDENCE-AND-REPORTING.md** + **docs/PHASE-C-INFRA.md**.
- **Evidence pipeline + NIST SP 800‑115 reporting** ✅ (headline): `@redcell/evidence` (NIST model +
  risk + `deriveEvidence` + `validateClaim` + `buildFindingBlock`, 9 tests); an LLM **Evidence
  Collector** runs during the engagement (`evidence/collect.ts`, wired into `mapFlowFindings`) and
  stores structured NIST evidence per finding; the **report engine** is NIST‑bound with per‑finding
  evidence blocks (system · steps · PoC · risk) across 4 perspectives; **prove‑before‑report** flags
  claims that outran their evidence; a guided **custom report builder** compiles any authority's
  format (e.g. N.J.A.C. 13:69D) from the same evidence. UX‑verified.
- **C4 Validator (prove‑before‑report)** ✅ — enforces evidence for exploit claims.
- **C2 Credentials vault** ✅ — `credentials` (0009) + AES‑256‑GCM (`secrets/vault.ts`) + gateway +
  Scope‑tab UI; secret never leaves the server (masked). UX‑verified.
- **C3 Egress cage** ✅ generator — `@redcell/policy` `buildEgressAllowlist`/`renderNftables`
  (default‑drop nftables from scope; DB host never allowed; +3 tests). Runtime = documented Ubuntu
  gVisor/nftables deploy step.
- **C1 Live shells** — broker software + governance + UI ready (honest "not provisioned"); **live
  msfrpcd + Sliver standup + SMB exploit on .226 is the ready‑to‑run capstone** (commands in
  PHASE‑C‑INFRA.md; user authorized).
- **C5 Connectors** — `@redcell/connectivity` written + documented; connections panel/enrollment UI
  is the remaining wire‑up.

### Phase D — Enterprise/scale tail (external‑service dependent)
- **D1.** WorkOS SSO/SAML + SCIM. **D2.** Stripe billing + usage metering (feeds LLM‑spend KPI).
- **D3.** Integrations (Jira/Slack/ServiceNow/SIEM). **D4.** Scheduled/Continuous cadence engine.

## 8. Status & next
**Phase A is complete** (see above) — the engagement experience now matches the prototype's density on
every core surface, against live data. **Next: Phase B** (Global Settings depth — Providers & Router,
Agent Engines/Strix, Autonomy & HITL, Members, Compliance detail+wizard, Branding). The one deep‑infra
item the user scoped in is **C1 — real C2 shells (MSF/Sliver)**; the egress cage (C3) and enterprise
tail (D) are deferred to a later hardening pass. Remaining Phase‑A tails folded into later phases:
`/clients/:id` detail, Engagement **Settings** tab (`InheritableSetting`), CVSS/CWE finding enrichment,
DOCX/Jira report export, and the ⌘K command palette.
