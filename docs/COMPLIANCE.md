# RedCell — Compliance Profiles & the Instruction Compiler

Regulatory configurability is a headline differentiator and the anchor of the Global-vs-Engagement
settings split (see `UI-UX-DESIGN.md` §6). This document defines **how a standard becomes agent
behavior and a mandated report** — the core mechanism. Implemented by the **Compliance Profile
Engine** in `apps/control-plane`.

## A profile compiles into four artifacts
A **ComplianceProfile** is versioned data that the engine turns into:
1. **Objectives** — a structured, ordered set of *testable* control objectives, each tagged with its
   source **clause** and methodology **phase** (pre-engagement / engagement / post-engagement).
2. **Constraints** — allowed tool classes, required-HITL actions, data retention, execution region,
   redaction rules.
3. **Compiled agent instruction** — objectives + the engagement's scope/RoE, rendered into the
   system instruction every agent receives (the "how the AI is instructed" view in the UI).
4. **Report format** — the exact report sections/evidence/retention the standard mandates, wired to
   the Report studio's template for that engagement.

```
Profile ─┬─ objectives ─────────────┐
         ├─ constraints ────────────┤→ Instruction Compiler ─→ agent system prompt (per run)
Engagement┤  scope + RoE + budget ──┘        │
         └─ selected profile ────────────────┴─→ report template (mandated sections)
```

## The Instruction Compiler (the heart)
At run dispatch the control plane computes **objectives ∩ scope ∩ RoE ∩ budget** and renders a
system instruction that:
- names the standard and its authority,
- lists the objectives to execute and gather evidence for, each with its clause reference,
- states in-scope targets and **hard-blocks** out-of-scope ones,
- sets constraints (tools, HITL gates, rate, window, residency),
- tells the agent to select the **minimal tool per objective** via the engine's Smart Container
  Management (nmap/nuclei/zap/sqlmap…), reusing the engine exactly as designed,
- specifies evidence to capture and the report template to emit.

**Bounded, not trusted:** the compiled instruction can never widen scope beyond the signed
authorization, and gated actions still require HITL approval at run time. The Authorization & Scope
Engine is the ceiling; the profile only narrows within it. The compiled prompt is **visible and
editable** in the UI — never a black box.

## Two profile classes

### Standard — curated, locked, exact
PCI DSS, HIPAA, SOC 2, GDPR, NIST SP 800-115, PTES/OSSTMM. These are authored by us against the
**source guidance** and shipped locked/versioned. They must be *exact* to the standard.
Example — **PCI DSS** is modeled on the *PCI Penetration Testing Guidance v1.1* (maps to DSS 11.4):
objectives cover scoping/CDE (§2), external & internal network-layer testing (11.4.3 / 11.4.2),
application-layer testing (§3.2), **segmentation testing** (11.4.5), exploitation & retest (11.4.4),
and reporting (§6). The report format uses the §6 mandated sections — executive summary, statement
of scope, methodology, limitations, testing narrative, segmentation results, findings, tools used,
cleanup — with **≥12-month evidence retention** and **annual + after-significant-change** frequency.
A firm may *fork* a standard profile to customize, but cannot silently edit the locked original.

### Custom — authored from any regulation (the non-standard path)
The platform must handle **whatever the user needs** — e.g. a *NJ Gaming Systems Assessment* per
**N.J.A.C. 13:69D**. The ingestion pipeline:
1. **Source** — name it, cite the authority, upload/paste the regulation (PDF/text/URL).
2. **AI extraction** — a model reads the document and proposes candidate testable objectives, **each
   cited to the clause it was drawn from**.
3. **Human review (mandatory)** — a qualified reviewer accepts / edits / rejects each objective.
   Nothing is usable until approved. AI extraction is a drafting aid, never an authority on the law.
4. **Report format** — the AI proposes the report structure the regulation calls for (e.g. a DGE
   submission + control-objective conformance matrix); the user confirms or maps to a firm template.
5. **Constraints & save** — tools/HITL/residency/retention, then the profile joins the library and is
   selectable on any engagement, compiling identically to a standard profile.

## Engagement flow
On an engagement the lead **selects a profile** (Scope & Authorization → Test objectives). The
derived objectives display as the agents' run plan, the compiled instruction is viewable, and the
Report studio auto-selects the mandated template. Changing the profile re-derives objectives and
re-selects the report format.

## Guardrails (non-negotiable)
- Objectives never widen scope beyond the signed authorization.
- AI-extracted objectives require human approval before use; clause citations are preserved for audit.
- Standard profiles stay exact to source guidance and versioned; changes are new versions, audited.
- Every compile (profile version + scope + instruction hash) is written to the immutable audit log.
