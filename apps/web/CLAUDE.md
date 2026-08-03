# apps/web — RedCell Console (frontend)

The engagement-based UI. **Read `docs/UI-UX-DESIGN.md` first** — this file is the engineering
translation of that spec. If anything here conflicts with the UX spec, the UX spec wins.

## Prime directive
Build **engagement-first, not chat-first.** The app's spine is Organization → Client → Engagement →
(Runs, Findings, Report). The agent conversation is a panel inside the **Run workspace**, never a
top-level surface. There is no global "New chat".

## Stack
- React + TypeScript, **Vite**.
- **TanStack Router** (typed, nested routes mirror the engagement hierarchy) + **TanStack Query**
  (server state; no global Redux for server data).
- **`@redcell/design-system`** for all tokens/components — do not hand-roll styles or import raw
  colors. Light + dark, WCAG AA.
- WebSocket/SSE for live run streams (reuse PentAGI's stream transport; restructure the UI around it).

## Reuse from PentAGI, restructure the IA
PentAGI's React console already implements the hard real-time bits: agent/flow streaming, tool-call
rendering, terminal output, flow tree. **Reuse those components**; throw away its chat-centric
navigation and information architecture. Concretely:
- Keep: flow-tree renderer, live activity/reasoning stream, terminal panel, report viewer.
- Replace: top-level nav, routing, "chat" as the home, its settings screens, its theme.
- Wrap: every data call goes through the control plane (tenant + auth context), not the engine
  directly.

## Route map (mirrors the IA)
```
/                                   → Portfolio Dashboard
/clients                            → Clients
/clients/:clientId                  → Client detail
/engagements                        → Engagements list (the project index)
/engagements/:id                    → Engagement Overview
/engagements/:id/scope              → Scope & Authorization
/engagements/:id/runs               → Runs list
/engagements/:id/runs/:runId        → Run workspace (multi-panel; the reframed chat)
/engagements/:id/findings           → Findings (triage board + table)
/engagements/:id/report             → Report studio
/engagements/:id/team               → Team & client stakeholders
/engagements/:id/activity           → Audit log (engagement-scoped)
/engagements/:id/settings           → Engagement Settings (overrides; see UX spec §6)
/findings                           → global Findings Library
/agents                             → Agents & Tools (firm defaults)
/settings/*                         → Global Settings (firm altitude; see §6)
```

## Layout shell
- Persistent **primary sidebar** (global nav) — collapsible to icons.
- **Engagement context bar** when under `/engagements/:id/*`: breadcrumb `Client ▸ Engagement`,
  engagement switcher, **authorization badge**, status pill.
- **Engagement sub-nav** (tabs) for the engagement sections.
- **Command palette** (⌘K/Ctrl-K): navigate + actions (New Run, switch model, open settings).

## Settings: two altitudes, one component pattern
- `/settings/*` = firm-wide (admin-owned). `/engagements/:id/settings` = per-engagement overrides
  (lead-owned).
- Build one `<InheritableSetting>` control: shows the inherited firm default, an **Override** toggle,
  the overridden value, and a **Reset to default** link. Use it for every engagement-level setting so
  the altitude in effect is always visible. See UX spec §6 for the full matrix of which setting lives
  where.

## Run workspace composition
Multi-panel (see UX spec §5.6): Task Tree | Activity+Reasoning stream / Live Terminal |
Scope+Status+Findings feed. HITL approval gates render as **inline blocking cards**, not messages.
Objective is captured once at run creation (feeds PentAGI's NL planner), not via an open chat prompt.

## State & data rules
- All server data via TanStack Query keyed by `[org, engagement, resource]`. Never fetch across
  tenants.
- Role-aware rendering: `client-stakeholder` sees a read-only, branded subset (findings + remediation
  for their engagement only). Enforce on the server too — UI hiding is not security.
- Optimistic UI only for low-risk actions; never for authorization/scope changes.

## Conventions
- Files `kebab-case`; components `PascalCase`; hooks `useX`.
- No inline hex/px for design values — use design-system tokens.
- Every interactive element: visible focus state, keyboard operable, `aria` labels.
- Copy: name things by what the user recognizes (Engagement, Run, Finding, Scope) — never
  "conversation/session/chat".

## Definition of done for a screen
Light+dark correct · empty/loading/error states · keyboard + screen-reader operable · tenant-scoped
data · matches the UX spec's altitude (global vs engagement) · no chat-first affordances.
