# docs — conventions

Reference material that the app-level `CLAUDE.md` files point to. Keep these authoritative and
current; when code and docs disagree, fix one deliberately.

## Index
- **`ARCHITECTURE.md`** — system tiers, the moat, key data flows.
- **`UI-UX-DESIGN.md`** — the engagement-based experience. The most important doc for the frontend;
  the source of truth for IA, navigation, the global-vs-engagement settings split, and visual
  language.
- **`LICENSING.md`** — resale-safe license rules, the PentAGI EULA caveat, the CI license gate.
- **`COMPLIANCE.md`** — the Compliance Profile Engine and starter profile library.
- **`REUSE-MAP.md`** — traceability of every feature to reuse (PentAGI / frameworks) vs custom moat.
  Update it whenever a feature is added, so "did we stray from reuse?" stays answerable.
- **`BUILD-PLAN.md`** — the incremental build sequence (M0–M7), testing architecture, and the master
  build prompt. Start here to actually build; work one milestone at a time, tests green before the next.
- **`ENGINE-EVALUATION.md`** — agent-engine decisions: CAI out (license), PentAGI base, Strix web-app
  graph as a pluggable specialist engine, and the "prove-before-report" validator pattern. Reuse
  tested graphs; never re-invent orchestration.

## Conventions
- Product/domain nouns are fixed: Organization, Client, **Engagement** (the project), Run, Finding,
  Report, Scope, Authorization, Compliance Profile. Never introduce "chat/conversation/session" as a
  domain concept.
- Markdown, wrapped ~100 cols, tables for matrices.
- When a decision changes, update the doc **and** the affected app `CLAUDE.md` in the same change.
