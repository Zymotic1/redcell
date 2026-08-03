# RedCell — Independent Audit of Gates M1–M3 (+ remediation)

Four independent, fresh-context auditors reviewed the code and SQL adversarially against
`BUILD-PLAN.md`, `COMPLIANCE.md`, `UI-UX-DESIGN.md`, and the prototype. Automated evidence
(full test suite incl. the live lab run, typechecks) was captured separately. This records the
findings and what was remediated.

## Verdicts (as audited)
| Gate | Verdict | Core finding |
|------|---------|--------------|
| **M1** trust spine | MAJOR GAPS → **remediated** | Data-layer core (RLS isolation, DB dispatch gate) sound; but authorization was self-signable, RBAC not enforced on direct DB writes, and no software egress cage. |
| **M2** agentic slice | **SOUND** (minor gaps) | All 4 acceptance criteria pass with real, fail-closed, double-enforced controls. Interim-vs-PentAGI disclosed honestly. |
| **M3** compliance | MINOR GAPS → **remediated** | Mechanism genuinely implemented (compile, custom-approval guardrail, PCI §6); tool-class enforcement was exploit-only and findings weren't redacted. |
| **UX** fidelity | **STRONG** | Engagement-first IA + no-run-without-auth honored; tokens + trust components ported cleanly. |

## Remediated in this pass
**M1**
- **Authorization can no longer be self-forged.** `authorizations` is now service_role-write-only (RLS,
  migration 0005). Signing moved server-side: `POST /api/engagements/:id/authorization` — lead+ only,
  **server-generated HMAC signature**, audited (`authorization.grant`/`.revoke`). Web calls the gateway.
- **RBAC enforced at the data layer (migration 0005).** User-managed tables (clients, engagements,
  scope_targets, compliance_profiles, connections, llm_settings) → members read, owner/admin/lead write.
  Trust tables (authorizations, runs, findings, reports) → members read, **service_role writes only**.
  memberships → owner/admin manage. New test `rbac-policies.test.ts` proves an analyst cannot write and
  authorizations/findings are not client-writable.
- **Software egress cage.** `scan.ts` primitives (`nmapScan`/`httpProbe`) + the exploit probe now
  `assertInScope()` and throw `EgressBlockedError` before any socket — no scan path can touch an
  out-of-scope host even if a caller forgets. New security test `egress-guard.test.ts`.

**M3**
- Compliance profile now constrains **all** tool classes (recon/scan/exploit), not just exploit.
- **Redaction applied to findings** in the report (PAN/token leak closed), not only narrative.
- Assigning an **unapproved** custom profile to an engagement is rejected (409); the preview compile is
  now audited (`compliance.compile.preview`) — "every compile is audited" guardrail honored.
- Token budget threaded into the compiler context.

**M2 / UX**
- Stale live-lab test updated to drive through the HITL gate (recon → pause → approve → complete).
- Corrected a stale comment; `#fff`→`--on-accent`; "Chat model"→"Completion model"; `aria-current` +
  visible focus states on nav/sub-nav.

## Deferred (tracked, not silently dropped)
1. **Network-layer sandbox** (gVisor/Firecracker egress allowlist in `infra/`). The software egress cage
   is in place; the *physical* "traffic cannot leave" layer is a deployment/infra deliverable (M7-adjacent).
2. **`InheritableSetting` control + engagement-settings altitude** (`/engagements/:id/settings`). Named an
   M0 component; the two-altitude split is currently firm-level only. UI work for a later pass.
3. **Editable compiled instruction** (COMPLIANCE.md wants visible *and* editable). Currently visible +
   hashed + audited; per-engagement instruction override editing is a later enhancement.
4. **Inline-style → design-system components** drift (context bar/sub-nav/run panels); server-generated
   PDF (currently browser print-to-PDF, acceptable "basic").

## Post-remediation state
86 tests pass (incl. live governed run, RLS isolation, dispatch gate, egress guard, RBAC, compliance §6);
all packages typecheck; both apps build. Enforcement is path-independent (RLS + DB triggers), not UI-only.
