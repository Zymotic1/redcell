# apps/control-plane — the business layer (your moat)

Everything PentAGI does not provide and that a SaaS lives or dies on. **This is where your original
IP concentrates.** The engine runs the agents; the control plane decides *who* may run *what*
against *which* targets, *how* it's constrained, and *how you get paid*.

## Responsibilities
1. **Identity & tenancy** — orgs, users, roles (RBAC), enterprise SSO/SAML/OIDC + SCIM (WorkOS or
   Auth0). Replaces PentAGI's Bearer-token auth. Every request carries an authenticated
   `org_id` + `role`.
2. **Domain model** — Organization, Client, Engagement, Scope, Authorization, Run (ref to engine),
   Finding, Report, ComplianceProfile, AuditEvent. Postgres with **row-level security**; every table
   has `org_id`.
3. **Authorization & Scope Engine** — the trust core (below).
4. **Compliance Profile Engine** — regulatory configurability (below).
5. **Billing & metering** — Stripe subscriptions + usage (engagement-hours, LLM tokens from the
   router). Per-tenant budgets enforced before dispatching runs.
6. **Integrations** — Jira, ServiceNow, Slack; outbound webhooks.
7. **Orchestration gateway** — the *only* path from web → engine. The web app never calls the engine
   directly; the control plane injects tenant context, scope constraints, and budget checks.

## Stack
Go (co-locate with the engine so you can share types and extend its GraphQL, or a thin standalone
service in front). GraphQL for the web console; internal gRPC/REST to the engine. Postgres + RLS.

## Authorization & Scope Engine (never compromise this)
- An **Engagement cannot dispatch a Run** unless it has a **valid, signed Authorization** (approver,
  evidence, validity window) and a defined **Scope** (in-scope CIDRs/domains/URLs) — enforce in the
  API, not just the UI.
- Scope is enforced at **two layers**: (1) policy check here before/while dispatching; (2) the
  sandbox egress allowlist in `infra/` so out-of-scope traffic physically cannot leave.
- Action classes (recon/scan/exploit/cred) each carry a required authorization level and optional
  **HITL gate**; the engine asks the control plane for approval before gated actions.
- Every decision (allowed/blocked/gated) is written to the immutable audit log.

## Compliance Profile Engine (regulatory configurability)
- A **ComplianceProfile** is versioned data, not code:
  `allowed_tool_classes`, `required_hitl_actions`, `data_retention_days`, `execution_region`,
  `redaction_rules`, `report_template`, `methodology_checklist`.
- Firm authors the **library** (Global Settings); each Engagement **selects** one (Engagement
  Settings). The engine receives the *intersection* of profile ∩ scope ∩ budget as its run
  constraints.
- Ship starter profiles: PCI DSS, HIPAA, GDPR/data-residency, NIST SP 800-115, PTES/OSSTMM,
  SOC 2/ISO 27001. Adding a market later = a new profile, not a code change.

## Boundaries & rules
- The engine is **untrusted with authorization** — it executes within constraints the control plane
  gives it; it never self-authorizes.
- Tenant isolation is absolute: no query, cache, or engine job crosses `org_id`.
- All money/scope/authorization mutations are audited and never optimistic.
- Secrets via the secret manager (`infra/`), never in DB plaintext or env files.
