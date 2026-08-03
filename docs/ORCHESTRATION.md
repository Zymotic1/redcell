# Engine Orchestration — the Conductor

> How RedCell lets the agents autonomously pick the **best** framework for each task, makes
> specialist engines (Strix, MSF, Sliver…) **complement** the generalist (PentAGI) instead of
> competing, and — critically — keeps all of that machinery **invisible to the operator**.

## The problem

We reuse several agentic/offensive frameworks, each best at something:

| Engine | Best at | Kind | License |
|---|---|---|---|
| **PentAGI** | generalist orchestration, network/multi‑domain, recon, knowledge graph | agentic | MIT |
| **Strix** | web‑app: crawl → inject → **validate (prove, kill false‑positives)** → report | agentic | Apache‑2.0 |
| **Metasploit** | exploitation + hundreds of post‑ex modules, Meterpreter sessions | C2 | BSD‑3 |
| **Sliver** | modern implants, mTLS/DNS/HTTPS, isolated (GPL, never linked in‑core) | C2 | GPL‑3.0 |

Two failure modes to avoid:
1. **Static routing** ("web app → Strix, network → PentAGI") — ignores that a *single* engagement
   crosses domains and that the right engine is a per‑*task* decision, not a per‑engagement one.
2. **Competition** — two engines attacking the same surface duplicate work, double the blast radius,
   and produce conflicting findings.

## The model — a Conductor over a Capability Registry

RedCell does **not** run engines in parallel on the same work. A **Conductor** owns the plan and
assigns **exactly one engine per task**. Engines complement by owning **disjoint** slices of the work.

```
Mission ─▶ Conductor ─▶ phase pipeline of Tasks
                         each Task ─▶ selectEngine() ─▶ one owner
                         handoffs sequence owners; results merge into ONE finding stream
```

### 1. Capability Registry (data, not code)
Every engine declares a `EngineCapability`: the `domains` it covers (`web-app`, `network`, `cloud`,
`mobile`, `red-team`), the `phases` it can run (`recon`, `scan`, `exploit`, `validate`, `post-ex`,
`report`), a per‑domain **strength score**, license/isolation constraints, and whether it needs a
live session. Adding an engine = adding a registry entry + an adapter; **no routing code changes.**

### 2. `selectEngine(task, context)` — capability‑scored, autonomy‑respecting
For a task `{domain, phase, target}` it:
- filters to engines that are **enabled** and **capable** of `(domain, phase)` and **allowed** by
  compliance (tool‑class) and license/isolation policy;
- scores each by `domainStrength × phaseFit × firmPreference × recentSuccess`;
- returns a **ranked recommendation with rationale + confidence**, not a hard pick.

The final choice is the **agents'** to make. The Conductor hands the ranked recommendation to the
LLM planner, which reasons about the concrete scenario and may override — *that is the autonomy the
platform is built to give*. When autonomy is dialled down (Supervised mode) or confidence is high,
the deterministic top pick is used without a round‑trip. Either way the Conductor records **why**.

### 3. Complement, never compete — the ownership invariant
- **PentAGI** is the prime contractor: it owns recon, cross‑surface synthesis, network/multi‑domain
  work, and the glue. It is also the *default* owner of any task no specialist is clearly better at.
- A **specialist** is assigned a task only when its domain strength for that task beats the
  generalist by a margin. When PentAGI's recon surfaces a **web application**, the Conductor hands
  the *injection/validation* sub‑tasks to **Strix** (whose validator proves the bug and kills false
  positives) while PentAGI keeps everything around them. They never touch the same surface at once.
- When exploitation returns a **session**, the Conductor hands post‑ex to the **C2 layer**
  (MSF/Sliver) — again a disjoint owner, sequenced *after* validation.
- Results from every owner normalize into **one** finding stream, deduplicated, so the operator sees
  a single coherent narrative — not four tools' worth of chatter.

This is the "best‑in‑breed" contract: each engine does only what it is best at, the generalist owns
the seams, and the agents choose the path.

## The other half — the machinery is invisible (the "car" rule)

> When you build a car you don't print the parts list across the dashboard. The driver gets in,
> drives, and it works. The operator sees **capabilities and outcomes**, never tool or engine names.

Every operator‑facing string passes through a **presentation normalizer** that maps raw
tool/engine vocabulary to a **capability vocabulary**:

| Under the hood (never shown) | What the operator reads |
|---|---|
| `nmap -sV`, masscan | "Mapping reachable services" |
| `sqlmap`, injection payloads, `' OR 1=1--` | "Testing injection surfaces" |
| Strix validator confirms | "Confirming exploitability" |
| Meterpreter / Sliver session opens | "Interactive access established" |
| `hashdump`, mimikatz | "Recovering credential material" |
| "PentAGI flow", "Strix graph" | "the assessment", "the web‑app assessment" |

Rules:
- **Runtime/operator surfaces** — run activity stream, findings, reports, sessions console, the
  Activity timeline — are normalized. No product string names a tool or engine.
- **Evidence is preserved** — the raw command/tool detail still lives in each finding's `evidence`
  and in the immutable audit record for reproducibility/forensics; it is simply not *surfaced* as
  chrome. (A report's evidence block may show a sanitized request/response because that *is* the
  finding, but it is never framed as "sqlmap said…".)
- **One deliberate exception:** Settings → **Agent Engines** and **C2 & Post‑Ex** name the engines
  on purpose — that is the *mechanic's garage* where an admin enables frameworks and reasons about
  their licenses. The driver's seat (everything an analyst/operator watches during work) never does.

## Where it lives
- `@redcell/orchestration` — pure logic: the registry, `selectEngine`, the `planEngagement`
  Conductor, and the `presentation` normalizer. No I/O, fully unit‑tested.
- `apps/control-plane` — the run dispatcher calls `planEngagement` to annotate the mission with the
  engine plan (so the engine's own planner receives capability guidance), and streams normalized
  activity.
- `apps/web` — every operator surface renders through the normalizer.
- `apps/engine` (PentAGI) + future Strix/MSF/Sliver adapters implement the `EngineAdapter` interface;
  only PentAGI is wired today, the rest are registry‑declared and adapter‑pending (see PROTOTYPE‑PARITY C1).
