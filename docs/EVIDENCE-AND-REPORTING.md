# Evidence Pipeline & NIST SP 800‑115 Reporting

> Reports are only as good as the evidence behind them. RedCell collects structured,
> standard‑bound evidence **during** the engagement and compiles it into perspective‑specific
> reports that are **bound to NIST SP 800‑115** — never claiming something the evidence
> doesn't support.

## The pipeline

```
run (agents) ──▶ findings ──▶ Evidence Collector ──▶ NistEvidence (stored per finding)
                                                        │
                     Report studio ◀── Report Engine ◀──┘
                     (audiences + custom templates, each NIST‑bound, prove‑before‑report)
```

### 1. The Evidence Collector (a well‑scoped agent)
`apps/control-plane/src/evidence/collect.ts` runs **as each finding is mapped from a run**
(`mapFlowFindings`). It is an LLM‑driven agent with one job (`EVIDENCE_AGENT_PROMPT`): read the
raw engine output for one finding and organize it into the five NIST‑mandated pieces —

- **system details** (affected asset: target, service, port, version),
- a **comprehensive vulnerability description** (+ CWE/CVE/CVSS/category),
- the **steps taken to exploit** (the exact reproduction),
- **proof‑of‑concept evidence** (request/response, extracted sample, command output),
- a **risk impact assessment** (NIST likelihood × impact).

It **never invents facts**: the deterministic baseline (`@redcell/evidence` `deriveEvidence`)
grounds every field in the raw output, and the LLM is only allowed to *organize*, not upgrade,
a claim — `succeeded` stays false unless the raw output proves it. The structured evidence is
stored on the finding (`findings.evidence.nist`) so it exists **before** any report is written.

### 2. Prove‑before‑report (Phase C4)
`@redcell/evidence` `validateClaim` enforces the standard: a finding that **claims a successful
exploit** must carry an identified system, ≥1 exploitation step, ≥1 proof‑of‑concept artifact,
and a risk rating. If any is missing, the report renders the finding at **reduced confidence with
an explicit "Evidence gap" note** and lists it in the report header. The narrative can never
outrun the evidence.

### 3. The Report Engine (NIST‑bound, multi‑perspective)
`apps/control-plane/src/reports/generate.ts` compiles a report from the stored evidence. The
**perspective** (audience) reshapes framing; the **content stays bound to the evidence**:

| Perspective | Framing | Structure |
|---|---|---|
| **Senior Management** | business risk, no jargon | summary · business risk · priorities · posture |
| **Customer Report** | full technical findings | summary · scope · narrative · evidence findings · remediation |
| **Regulatory** | assessor / standard | **NIST SP 800‑115** + requirement crosswalk + attestation |
| **Technical** | engineering | **full NIST SP 800‑115** structure |

The **Findings & Evidence** section renders each finding via `buildFindingBlock` — system details,
description, steps taken to exploit, proof‑of‑concept, and the risk impact assessment — exactly as
NIST SP 800‑115 requires. Technical/Regulatory reports carry a green **NIST SP 800‑115** badge.

### 4. Custom report builder
Settings → **Report Templates** is a guided builder: name the format, cite the authority (e.g.
**N.J.A.C. 13:69D‑2.1..2.4**), and assemble sections from a palette of building blocks (Assessment
Summary, Findings & Evidence, Control‑Objective Conformance, Methodology, Attestation, …). Saved
templates appear as tabs in every engagement's Report studio and compile from the **same collected
evidence** — so a state‑gaming assessment or any regulator's format is one build away, still
evidence‑bound. (The N.J.A.C. example is illustrative — any authority/section set works.)

## Where it lives
- `@redcell/evidence` — pure model + risk + `deriveEvidence` + `validateClaim` + `buildFindingBlock` (tested).
- `apps/control-plane/src/evidence/collect.ts` — the LLM Evidence Collector (runs during the engagement).
- `apps/control-plane/src/reports/generate.ts` — the NIST‑bound, multi‑perspective + custom‑template engine.
- `apps/web` — Report studio (audiences + custom tabs) rendering the NIST evidence blocks.
