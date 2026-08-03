# RedCell — Agent-Engine Evaluation & Decision

**Principle: reuse tested multi-agent graphs; never re-invent orchestration.** We fork a proven engine
(PentAGI) and, where a *benchmarked* specialist graph already exists, we reuse that implementation
rather than hand-authoring a lookalike. Re-drawing a tested agent graph as new prompts *is*
reinvention — the exact thing we avoid.

## Candidates

| Framework | License | Reusable in a product? | Strength |
|-----------|---------|------------------------|----------|
| **PentAGI** | MIT | ✅ yes | Broad platform: multi-agent orchestrator, tools, LLM router, knowledge graph, rebrandable UI |
| **Strix** | Apache-2.0 | ✅ yes (caveats) | Best-in-class **web-app** graph; benchmarked 96% on XBEN (~$3.37/challenge); explicit **Validator** agent |
| **CAI** | Dual / research | ❌ **no** | Capable, but commercial/production use prohibited without a paid license — **disqualified** |

## Decisions

1. **CAI is out of the product.** License forbids commercial/production use; `CAI_LICENSE_OFF=1` is
   research-only, not a commercial grant. Study its guardrail/prompt-injection patterns; ship none of
   its code.
2. **PentAGI stays the base/platform** (MIT, broad, full-stack, rebrandable UI, not a direct SaaS
   competitor) and provides the **network/broad** agent graph (Researcher → Executor → Adviser →
   Reporter).
3. **Agent graphs are pluggable per engagement type.** The engine layer is not a single hard-wired
   flow; RedCell selects a graph by domain and governs every hand-off. This is possible because the
   moat *constrains and drives* the engine (see `REUSE-MAP.md`), so the graph underneath is swappable.
4. **Reuse Strix's web-app graph for web-app engagements** — its *actual, tested* agents
   (surface-mapper → injection-tester → **validator** → reporter), not a re-implementation. Apache-2.0
   permits it. Gate on an empirical bake-off (below) before wiring it in.

## Why the Validator matters (the accuracy pattern to capture)
Strix's edge is the **Validator agent that reproduces/proves each bug before it's recorded** — this is
why its false-positive rate is low and its benchmark high. It maps perfectly onto our HITL design:
**AI validates → then a human confirms** (the Finding-confirmation checkpoint). Whatever engine runs,
this "prove-before-report" step is a required part of any RedCell agent graph.

## Bake-off criteria (run before adopting Strix as an engine)
Benchmark PentAGI vs Strix on *representative RedCell workloads* (a set of real/target web apps + XBEN):
- **Accuracy** (true findings), **false-positive rate**, **cost/engagement**, **time-to-finding**,
  **evidence quality**.
- If Strix clearly wins on web-app, route "External web application" engagements to a Strix-backed
  engine; PentAGI keeps network/AD/cloud/multi-domain. Selection is invisible to the operator.

## Integration options (in order of fidelity)
1. **Strix as a specialist engine** behind RedCell's governance — most faithful; keeps its tested
   graph intact. Accept the second-engine maintenance cost (mitigated by the pluggable interface).
2. **Harvest Apache-2.0 components** (its HTTP-intercept proxy, exploit runtime) as *tools* behind
   PentAGI — if you want one engine but still reuse Strix's tested pieces.
3. ❌ Re-implement the graph as new PentAGI prompts — rejected: that is re-inventing a tested thing.

## Risks to manage
- Strix is a competitor with a hosted SaaS. Apache-2.0 on released versions is irrevocable, but pin a
  version and keep fork-ability; don't assume future versions stay Apache.
- Two engines = more surface. Only adopt the second engine if the bake-off data justifies it.
