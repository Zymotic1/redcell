# RedCell — UI/UX Design Specification

The single most important document for the frontend. It defines how a penetration-testing firm
experiences RedCell. **The product is organized around engagements (projects), not conversations.**

---

## 1. Design principles

1. **The engagement is the home.** Testers live inside a scoped project. Global surfaces exist to
   *get you into* an engagement or to administer the firm — never to do the actual work.
2. **Chat is a tool, not the tool.** PentAGI surfaces an agent conversation as the whole app.
   In RedCell the conversation is one panel inside a **Run workspace**, alongside the task tree,
   live terminal, scope, and findings feed. A user should always know *what engagement, what run,
   and what scope* they are in.
3. **State reads at a glance.** This is an operations console, not a document. Status, severity,
   authorization state, and run progress are encoded in form and color, not just text.
4. **Two clear altitudes of configuration.** Firm-wide defaults live in **Global Settings**;
   per-engagement overrides live in **Engagement Settings**. The user should never wonder which one
   they're editing (see §6).
5. **Trust is visible.** Authorization status, scope boundaries, and the audit trail are always one
   click away. A pentest firm sells trust; the UI must project it.
6. **Progressive disclosure.** A new engagement is guided; a veteran gets density and keyboard speed
   (command palette, bulk actions).

---

## 2. Personas & their primary jobs

| Persona | Lives in | Wants |
|--------|----------|-------|
| **Pentester / operator** | An engagement's Run workspace | Launch runs, watch/steer agents, triage findings |
| **Engagement lead** | Engagement overview + report | Scope, assign, review findings, ship the report |
| **Firm admin / owner** | Global settings | Users, SSO, billing, providers, compliance library, branding |
| **Client stakeholder** (external, read-only) | A shared engagement portal | See findings & remediation status for *their* engagement only |

Role drives navigation and permissions; the same screen adapts (client sees a read-only, branded
subset).

---

## 3. Information architecture

```
┌ GLOBAL (org altitude) ────────────────────────────────────────────┐
│  Portfolio Dashboard   cross-engagement health, this week's work   │
│  Clients               the companies you test for                  │
│  Engagements           all projects, filterable by client/status   │
│  Findings Library      every finding across engagements (search)   │
│  Agents & Tools        the roster + tool catalog (firm defaults)   │
│  Global Settings       firm-wide config (see §6)                   │
└────────────────────────────────────────────────────────────────────┘
        │ open an engagement ▼
┌ ENGAGEMENT (project altitude) ─────────────────────────────────────┐
│  Overview        status, scope summary, run activity, findings roll-up
│  Scope & Auth    targets, RoE, signed authorization, compliance profile
│  Runs            list of agentic runs → open a Run workspace         │
│  Findings        this engagement's findings, triage board            │
│  Report          the deliverable (report studio)                    │
│  Team            who's assigned + client stakeholders                │
│  Activity        immutable audit log for this engagement            │
│  Engagement Settings   per-engagement overrides (see §6)            │
└────────────────────────────────────────────────────────────────────┘
```

---

## 4. Navigation model

- **Primary sidebar (left, persistent):** the GLOBAL items above. Collapsible to icons. This is the
  firm-altitude nav and is always present.
- **Engagement context bar (top):** when inside an engagement, a breadcrumb
  `Client ▸ Engagement` with a fast **engagement switcher** dropdown, the engagement's
  **authorization badge** (see §7), and its status pill. This bar is how the user always knows where
  they are.
- **Engagement sub-nav (secondary, left or tab strip):** the ENGAGEMENT items. Appears only inside
  an engagement.
- **Command palette (⌘K / Ctrl-K):** jump to any client, engagement, run, or finding; launch a run;
  change model; open settings. Power-user speed layer.
- **No global chat entry point.** There is no "New chat" button anywhere. The equivalent action is
  **"New Run"**, and it only exists inside an engagement with an authorized scope.

---

## 5. Key screens

### 5.1 Portfolio Dashboard (landing after login)
Firm-wide operational picture — the opposite of a blank chat box.
- Row of KPI tiles: active engagements, runs in progress, criticals open, reports due.
- **Engagements needing attention** (stalled runs, awaiting approval, report overdue).
- Recent findings feed (severity-colored).
- LLM spend vs. budget (ties to per-tenant budgets).
- Quick actions: *New engagement*, *Open engagement*.

### 5.2 Clients
Card/table of client companies: logo, active engagement count, open criticals, last activity.
Clicking a client filters engagements to that client. Client record holds default compliance
profile, contacts, and (optional) the client read-only portal config.

### 5.3 Engagements list
The project index. Filter by client, status (`Draft · Authorized · Running · Review · Delivered ·
Closed`), lead, date. Each row: name, client, status pill, scope size, findings summary
(mini severity bars), progress, dates. **This is where a firm organizes its work** — sortable,
bulk-actionable, savable views.

### 5.4 Engagement Overview
The engagement's home page.
- Header: name, client, status, dates, lead, **authorization badge**.
- Scope summary (targets in scope, compliance profile applied).
- Run activity timeline.
- Findings roll-up by severity.
- Report readiness meter.
- Team avatars.

### 5.5 Scope & Authorization  *(trust surface — give it weight)*
- **Targets/scope editor:** CIDRs, domains, URLs, with in-scope/out-of-scope clearly separated.
- **Rules of Engagement:** windows, rate limits, allowed action classes, exclusions.
- **Signed authorization:** who authorized, evidence upload, validity dates. Until this is complete
  and valid, **runs cannot start** — the New Run button is disabled with an explanatory state.
- **Compliance profile:** pick from the firm's library (PCI/HIPAA/NIST/…); shows what it constrains.

### 5.6 Runs list → **Run workspace** (the reframed "chat")
A run is one agentic session against the engagement scope. The list shows each run's objective,
status, model, duration, findings produced. Opening a run is the **Run workspace** — a multi-panel
operations view, *not* a full-screen chat:

```
┌───────────────── Run: "External web app assessment" ── [Pause] [Stop] ─┐
│ TASK TREE            │  ACTIVITY / REASONING          │  SCOPE + STATUS │
│ Flow→Task→SubTask    │  (the agent conversation +     │  in-scope list  │
│ progress, live       │   tool calls stream — one      │  egress guard   │
│ status per node      │   panel, threaded, pausable)   │  model · budget │
│                      │                                │                 │
│                      │  ── LIVE TERMINAL ──────────── │  FINDINGS FEED  │
│                      │  container output, tool runs   │  new findings   │
│                      │                                │  as they land   │
│ [Approve step]  ← human-in-the-loop gate appears inline when required   │
└─────────────────────────────────────────────────────────────────────────┘
```
- The PentAGI flow (`Flow→Task→SubTask→Action`) drives the **Task Tree** panel.
- The natural-language planner is invoked by a **"Define objective"** input at run creation — the
  user writes the mission in plain English once; the planner decomposes it. It is *not* an
  open-ended chat prompt at the app root.
- HITL approval gates render inline as blocking cards, not buried in a message stream.

### 5.7 Findings (engagement) + Findings Library (global)
- Triage board (columns: `Triage · Confirmed · Reported · Remediated · Accepted-risk`) and a table.
- Finding detail: severity (CVSS 4.0), EPSS/KEV enrichment, evidence (request/response,
  screenshots, PoC), remediation, and the run/step it came from.
- Global Findings Library searches across all engagements (knowledge reuse, trend reporting).

### 5.8 Report studio
- AI-drafted executive summary + technical detail + remediation, **editable** by the lead.
- Template driven by the engagement's compliance profile; branded per the firm's white-label.
- Exports: branded PDF/HTML, SARIF/JSON/CSV; push to Jira/ServiceNow/Slack.
- Retest/delta reports comparing runs over time.

---

## 6. Global vs. Engagement settings — the balance

The rule: **Global Settings = firm-wide defaults & policy the admin owns. Engagement Settings =
per-project selections & overrides the lead owns.** Engagement settings *inherit* from global and
show the inherited value with an "override" affordance, so the user always sees what they're
changing and what it falls back to.

| Concern | Global Settings (firm) | Engagement Settings (project) |
|--------|------------------------|-------------------------------|
| Users & roles | Manage members, roles, RBAC | Assign existing members to this engagement |
| SSO / SCIM | Configure IdP | — |
| Billing & plan | Subscription, invoices, seats | (usage attributed to engagement) |
| LLM providers & keys | Add providers, org API keys | — |
| Model & agent defaults | Default model per agent, budgets | Override model/budget for this run set |
| Tool catalog | Enable/disable tools firm-wide | Restrict tools for this engagement |
| Compliance profiles | Author/maintain the profile **library** | **Select** the profile that applies here |
| Scope / RoE | Templates | The actual scope & authorization (lives here) |
| Report templates | Firm-branded master templates | Pick/tune template for this deliverable |
| Integrations | Connect Jira/Slack/ServiceNow | Map this engagement to a project/channel |
| Branding / white-label | Logo, colors, product name | (inherits) |
| Data retention | Firm default policy | Override per client/engagement contract |
| Notifications | Firm defaults | Per-engagement channel & thresholds |
| Audit log | Firm-wide, immutable | Filtered to this engagement (Activity tab) |

**Visual pattern for overrides:** an inherited field shows `Using firm default: GPT-5.4` with an
`Override` toggle; once overridden it shows the new value and a `Reset to default` link. Never make
the user guess which altitude is in effect.

---

## 7. Signature commercial-grade patterns

- **Authorization badge:** a persistent chip in the engagement context bar —
  `● Authorized · valid to 12 Aug` (green), `◐ Awaiting authorization` (amber, blocks runs),
  `✕ Expired` (red, blocks runs). This one component makes the firm's compliance posture legible
  at all times.
- **Severity system:** one consistent scale everywhere (see design system) — Critical / High /
  Medium / Low / Info — as chips, stripes on finding rows, and mini-bars in roll-ups.
- **Run status:** `Queued · Planning · Running · Awaiting approval · Paused · Completed · Failed`,
  each with an icon + color; shown in lists and the run header.
- **Scope guard indicator:** in the Run workspace, a live "egress: in-scope only" indicator with a
  count of blocked out-of-scope attempts — reassuring proof the cage is working.
- **Empty states that teach:** an engagement with no runs shows "Authorize the scope, then launch
  your first run", not a blinking cursor.

---

## 8. Visual design system (summary — full tokens in `packages/design-system/CLAUDE.md`)

- **Character:** a **Linear-style** security operations console — deep-slate dark by default, dense,
  high-contrast, engineered for power users. Precision over decoration; no consumer softness.
- **Palette (dark, primary):** background `#0B0F19`, surface cards `#121824`, hairline borders
  `#1E293B`. Body off-white `#F8FAFC`, headers pure white. A light theme exists but **dark is the
  identity**.
- **Raised surfaces, never heavy borders:** 1px `#1E293B` borders at 8–12px radius, plus a subtle
  inner top-highlight + soft drop shadow (micro-gradient) so cards read as gently raised.
- **Accent:** low-saturation indigo/violet `#6366F1` for primary actions, active nav, and focus —
  one token, white-labelable, kept distinct from severity.
- **Reserve crimson.** Pure red/crimson is used **only** for critical vulnerabilities and system
  alerts (e.g. the Staging Alert). High/medium use amber/yellow, low uses emerald, info uses slate —
  so a red element on screen always means "critical."
- **Type:** Inter-style sans for UI; JetBrains-Mono-style monospace for targets, IPs, CVEs, tool
  output, and system statuses. Tabular numerals wherever metrics align.
- **Density:** dense and data-rich — minimal whitespace, compact tables/boards, 8px spacing grid.
- **Motion:** minimal and functional (run progress, the alert pulse); respect
  `prefers-reduced-motion`.

---

## 9. Anti-patterns (do not ship these)

- ❌ A top-level chat box or "New chat" anywhere.
- ❌ Runs, agents, or findings that exist outside an engagement.
- ❌ A settings screen that mixes firm-wide policy with per-project selection on one undifferentiated
  page.
- ❌ Letting a run start without a valid, signed authorization.
- ❌ Using PentAGI's default single-org theme/branding in the shipped product.

---

## 10. Human-in-the-loop: the Staging Alert & post-exploitation

### Staging Alert — urgent interruption
When an agent stages an exploit whose action class is destructive against a **live/production**
target, the normal inline HITL gate is not enough — the UX must escalate:
- A **crimson, pulsing alert bar** appears in the Run workspace header (the theme shifts from indigo
  to crimson — the reserved-red rule in action).
- Opening it raises a **modal with a red glow** summarizing Action, Target (prod), Tool, Objective
  (+clause), Risk, and Blast radius, plus the staged payload evidence.
- The agent is **paused**; nothing runs until a decision. Four choices, safest first:
  **Run in isolated staging clone (recommended)** · **Approve on production** (danger styling) ·
  **Deny & continue** · **Modify parameters**.
- The staging-clone path is the headline safety feature: prove the exploit without risking the live
  system. Every decision is written to the audit log and requires the Lead role.

### Post-exploitation framework — bounded, never ad-hoc
After access is gained, a structured, gated sequence runs:
`Access established → Situational awareness (read-only) → Privilege escalation (HITL) →
Lateral movement (HITL, scope-bound) → Impact / data-access proof (evidence-only) →
Persistence (off by default, explicit approval) → Cleanup (mandatory)`.
Guardrails are visible in the UI: **evidence-only (no exfiltration), destructive persistence disabled
by default, cleanup mandatory, every step scope-checked and audited.** This is what makes autonomous
post-exploitation safe enough to sell.

### Operator takeover — the Sessions surface
When the agent returns a session (a shell/beacon), the human can **take over and drive it manually** —
the completion of the pentest lifecycle. This lives on its own **Sessions** sub-nav surface, kept
separate from the agentic Run workspace so neither view is crowded:
- The post-ex "Access established" row shows **Take control**, deep-linking to Sessions.
- Sessions = a list of live sessions (host, user, backend, transport, check-in) + an **interactive
  operator console**: Interactive shell · Post-ex modules · Files · Loot. A persistent
  `● MANUAL CONTROL` badge and **Return to agent** button make the control mode unambiguous — taking
  over pauses the agent for that session.
- **Reuse, don't rebuild the C2.** Sessions are brokered from proven frameworks behind one uniform
  console: **Metasploit** (BSD-3, msfrpcd/Meterpreter), **Mythic** (BSD-3, GraphQL + Docker agents),
  **Sliver** (GPL-3.0 — isolated behind gRPC), **Pupy** (BSD-3, optional). Each post-ex module button
  is tagged with its source framework; the operator sees one console regardless of backend. Managed in
  Global Settings → **C2 & Post-Ex**. See `LICENSING.md` for the copyleft-isolation rule.
- Manual control is **still bounded**: commands run inside engagement scope, persistence stays gated,
  and every keystroke is audited — the same trust envelope as the autonomous path.

---

## 11. Engagement creation & lifecycle cadence

### New-Engagement wizard
The one moment where client, scope, authorization, compliance, and engine config first come
together — a 6-step wizard (top-level view, launched from any **New engagement** button), so nothing
half-configured can start testing:
`Basics → Scope & targets → Authorization → Compliance → Engine & cadence → Review`.
The **Review** step is a readiness checklist (authorization valid · scope defined · profile compiled ·
ready to launch). The wizard is the enforcement point for "no run without signed authorization."

### Cadence — one-off, scheduled, continuous (competitive parity)
Set in wizard step 5 and shown on the Engagement Overview. **Continuous** mode keeps testing between
formal engagements, auto-triggers on significant change, and re-verifies fixes on a schedule — closing
the gap with continuous-pentest incumbents, but inside the same authorization/scope envelope.

### Attack-path proof
On the Engagement Overview, a horizontal **attack-path graph** shows the chained route to impact
(external recon → SQLi → session → priv-esc → customer-data exposure) — the "so what" behind isolated
findings, auto-assembled from run evidence and dropped into the executive report. Matches the
attack-path-proof capability that leading autonomous-pentest products lead with.

### Wizard vs. New Run — no overlap (deliberate)
Two different altitudes; keep them from duplicating each other:
- **New Engagement wizard** sets up the *container once*: client, scope, **connectivity**, authorization,
  compliance, engine config, cadence. It never launches anything.
- **New Run** executes *inside* an authorized engagement. It **inherits** scope/auth/compliance/
  connectivity/model (shown read-only as chips) and captures only an **objective**. A run can never
  exceed the engagement's signed scope. The New Run control is a small modal, not a second setup flow —
  this is the guardrail against re-asking for config the engagement already owns.
Everything the wizard captures is editable later in the engagement's own tabs (Scope & Authorization,
etc.) — same data, not a parallel flow.

### Connectivity & cloud (reaching remote environments)
Selected in wizard step 2 (**Scope & connectivity**) and managed as reusable assets in
**Settings → Connections**: External egress · **Internal connector** (one-line, outbound-only
WireGuard+mTLS appliance — no inbound firewall changes) · **Cloud** (AWS role+ExternalID / Azure WIF /
GCP SA, least-privilege, keyless where possible) · Site-to-site VPN. Cloud config/IAM testing is
agentless via the grant; in-VPC network testing uses a connector image. See `infra/CLAUDE.md`.

### Host discovery in the wizard
Yes — but *seeded*, not executed there. Step 2 lets you seed a range/domain; actual discovery runs as
the first authorized recon action **after** the signed authorization exists (step 3), consistent with
"no active scan without authorization." Full discovery also lives in the engagement's Scope tab.

---

## 12. Autonomy & Human-in-the-Loop architecture

HITL is a **designed system**, not scattered prompts. The principle: put a human in the loop **only
where judgment or consequence demands it** — otherwise autonomy is fast and cheap, and needless gates
train operators to click "approve" blindly (which is worse than no gate).

**Reuse:** PentAGI already provides the Ctrl-C interrupt and an **Adviser agent** that supervises for
looping/low-confidence. RedCell adds the *policy* (levels), the *gates* (typed checkpoints), and the
*audit*. Configured in Global Settings → **Autonomy & HITL**, overridable per engagement.

### Three checkpoint types
- **Autonomous (audit-only):** recon, enumeration, evidence collection, report drafting.
- **Advisory (notify, proceed unless stopped):** active scanning, finding confirmation, scope-ambiguity.
- **Mandatory / blocking (🔒 trust floor):** exploitation, credential attacks, destructive/production
  actions (Staging Alert), lateral movement, persistence, custom-compliance objective approval,
  authorization/scope changes, and report sign-off. These never lower, at any autonomy level.

### Three autonomy levels
`Supervised` (advisory → blocking) · `Semi-autonomous` (default) · `Autonomous + guardrails` (only the
floor blocks). Continuous engagements typically run the last; first/sensitive engagements the first.

### Where HITL most improves *accuracy* (not just safety)
- **Finding confirmation** — human filters false positives before they reach the client report.
- **Exploit validation** — human confirms before destructive proof (avoids breaking prod + false claims).
- **Compliance objective extraction** — mandatory human sign-off; the AI is never the authority on law.
- **Report sign-off** — the lead's edits are where autonomous output becomes a trustworthy deliverable.
- **AI-triggered escalation** — the Adviser pulls a human in when confidence is low. HITL both ways.

See `REUSE-MAP.md` for how this policy layer drives — rather than replaces — the PentAGI engine.
