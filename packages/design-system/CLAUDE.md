# packages/design-system — @redcell/design-system

Tokens + components that make the console feel like one commercial-grade product and make
white-labeling a one-line change. Everything visual in `apps/web` comes from here.

## Character
A serious security-operations console: dense-but-calm, confident, trustworthy. Not a consumer chat
app. Precision over decoration.

## Token architecture (CSS custom properties)
Three token tiers so themes and white-label are clean:
1. **Primitive** — raw scales (`--graphite-900`, `--indigo-500`, …).
2. **Semantic** — role tokens the app uses (`--bg`, `--surface`, `--text`, `--accent`,
   `--border`, severity + state tokens). Components reference *only* these.
3. **Brand override** — a tiny set (`--brand-accent`, `--brand-logo`, product name) a customer swaps
   to re-skin the whole app. White-label = override this tier per tenant.

### Neutrals
Cool graphite/ink, deliberately hue-biased toward the accent (not pure grey). Light and dark are
**both first-class** — define semantic tokens under `:root`, `@media (prefers-color-scheme: dark)`,
and `[data-theme]` overrides. WCAG AA minimum on both.

### Accent (brand)
One confident hue. **Default: deep indigo/violet (`~#5B57D6`).** Used for primary actions, active
nav, focus rings, selected state. Kept deliberately **distinct from severity colors** so status
never competes with the brand. Swappable via `--brand-accent`.

### Semantic — severity (data, not brand)
The one severity scale used everywhere (chips, finding-row stripes, roll-up mini-bars):
`Critical` `High` `Medium` `Low` `Info`. Distinct, colorblind-safe hues; never reuse the brand accent
for these.

### Semantic — state
`success` `warning` `danger` `info` for run status, authorization badge, toasts.

## Type
- **UI:** a clean humanist sans.
- **Mono:** for targets, IPs, tool output, code, CVEs (the domain vernacular). Tabular numerals for
  aligned metrics.
- One type scale, applied consistently; headings balanced.

## Core components (build these first — they encode the product's patterns)
- `AuthorizationBadge` — Authorized / Awaiting / Expired (green/amber/red); the trust signal in the
  engagement context bar.
- `SeverityChip` + `SeverityBar` — the shared severity language.
- `StatusPill` — engagement + run statuses with icon+color.
- `InheritableSetting` — the global-vs-engagement override control (shows inherited default, override
  toggle, reset link). Central to the settings-altitude UX.
- `StatTile`, `KpiRow` — dashboard metrics.
- `DataTable` (with compact density mode), `Board` (triage columns).
- `PanelGroup` — the Run workspace multi-panel layout.
- `CommandPalette`.
- App shell: `Sidebar`, `EngagementContextBar`, `SubNav`.

## Rules
- 8px spacing grid; comfortable default + compact mode for tables/boards.
- Motion minimal and functional; honor `prefers-reduced-motion`.
- No component reads a primitive or raw hex directly — semantic tokens only.
- Ship Storybook; every component documents light+dark and its states.
