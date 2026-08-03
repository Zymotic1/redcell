# RedCell ← PentAGI integration (fork overlay)

`apps/engine/` is a fork of the MIT-licensed **PentAGI** engine (`upstream` remote →
github.com/vxcontrol/pentagi). RedCell reuses PentAGI for the agentic capability and wraps it in the
governance moat (`apps/control-plane`). Do not rebuild agents/flows/tool-running/the LLM router — drive
them.

## Licensing (resolved — see the EULA in this dir)
PentAGI is dual-covered: **MIT on the source** + an **EULA on "the software as a whole (incl. pre-built
Docker images + web UI)"**. The EULA restricts sublicense/sell/distribute, **but** states MIT prevails
over the EULA *with respect to the source code*.
- **Resale-safe path:** build the engine **from the MIT source** (this fork), ship **our own console**
  (`apps/web`, replacing their web UI), and **do not redistribute vxcontrol's pre-built images** in the
  product. MIT permits reselling derivatives of the source.
- **Local dev/integration:** running their published image on our own infra is within the license grant
  (self-deployment) — used here to integrate/verify, not shipped.

## API surface (how we drive it)
PentAGI exposes **GraphQL on `:8443` (HTTPS)**. Key operations (`backend/pkg/graph/schema.graphqls`):
- `createFlow(modelProvider: String!, input: String!, resourceIds: [ID!]): Flow!` — **the dispatch
  entry point.** `input` = the natural-language mission; `modelProvider` selects the LLM.
- `putUserInput(flowId, input, modelProvider)` — HITL / continue.
- `stopFlow(flowId)` / `finishFlow(flowId)`.
- `createAPIToken(...)` — programmatic auth (avoid the web cookie).
- Providers configured via env (`ANTHROPIC_API_KEY`, `OPEN_AI_KEY`, `OLLAMA_SERVER_URL`, …) — matches
  our tenant LLM settings (Anthropic/OpenAI/Ollama).

## The compile boundary (reuse-map)
```
ComplianceProfile ∩ Scope ∩ RoE ∩ Autonomy  ──▶ compiled agent instruction (@redcell/compliance)
        (our governance cage)                        │  = createFlow.input
                                                      ▼
   control-plane gateway ──GraphQL createFlow──▶ PentAGI (multi-agent flow, Docker smart-containers)
        │                                             │  flow status + terminals + tasks
        └──◀ poll/subscribe ── map results ──▶ our tenant-scoped `findings` (RLS)
```
- Our **dispatch gate** (DB trigger) + **scope/auth/compliance/HITL** stay the enforcement.
- The **egress cage** (`scan.ts` guard today; infra/ network sandbox next) bounds PentAGI's containers.
- PentAGI's own HITL (interrupt/adviser) composes with our HITL gate.

## Integration status
- [x] Fork MIT source into `apps/engine` (+ `upstream` remote).
- [x] EULA analysis → resale-safe via source-build.
- [x] Docker verified here (pgvector up); engine image pulling.
- [ ] Stand up the engine; confirm GraphQL `:8443` responds; mint an API token.
- [ ] `EngineClient` in control-plane: `createFlow` with the compiled instruction + provider mapping.
- [ ] Map PentAGI flow results → tenant `findings`; poll/subscribe status → run activity.
- [ ] Feature-flag `ENGINE_MODE=pentagi|interim`; retire the interim executor once verified.
- [ ] Governed run through PentAGI vs the lab (10.88.12.226), proven end-to-end.

## Fork discipline
Keep the diff small; re-pull `upstream` between milestones; the moat lives in `apps/control-plane`,
never inside the engine. Build our own image from this source for production.
