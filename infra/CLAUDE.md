# infra — sandbox, isolation, deployment

The hardest and most existential engineering in RedCell. A sandbox escape or an out-of-scope hit is
a company-ending event in this category. Over-invest here.

## Sandbox fabric (the cage)
- The engine runs tool containers via PentAGI's Smart Container Management. **Harden that execution
  into hostile, per-tenant, per-engagement isolation:** run under **gVisor** or **Firecracker
  micro-VMs**, not shared Docker.
- **Ephemeral:** a fresh sandbox per engagement/run, destroyed after — no cross-tenant residue.
- **Egress = scope, at the network layer.** The sandbox's outbound allowlist is derived from the
  engagement's in-scope targets. Out-of-scope packets cannot physically leave, independent of what
  the agent decides. This is the second half of the Authorization & Scope Engine (the first is the
  policy check in `apps/control-plane`).
- **MCP tool sidecars are attack-traffic originators — cage them identically.** The Playwright, OWASP
  ZAP, and Metasploit MCP sidecars (`apps/engine/docker-compose.yml`, `mcp`/`mcp-exploit` profiles)
  send requests/scans/exploits directly to the target on the agent's behalf. When the network cage is
  implemented, its outbound allowlist MUST bound `zap`, `playwright-mcp`, and `msf` exactly as it bounds
  the `pentagi-terminal-*` tool containers — otherwise the agent could reach out-of-scope hosts through
  a sidecar. Until the network cage lands, scope for these sidecars is enforced only at the control
  plane (dispatch gate + in-scope targets injected into the mission) + the connectivity policy; treat
  that as an interim posture, not the guarantee. The sidecars run OFF by default (compose profiles).
- **Resource caps** to prevent runaway/DoS behavior; blocked-egress attempts are counted and surfaced
  in the Run workspace scope-guard indicator.

## Multi-tenancy isolation
- No shared containers, KB/graph namespaces, or artifact buckets across `org_id`.
- Postgres row-level security enforced; MinIO buckets/prefixes partitioned per tenant.

## Data stores (inherited from PentAGI, operated by us)
Postgres + pgvector · Neo4j (Graphiti) · Redis · MinIO (S3-compatible). Add: per-tenant KMS keys,
backup/retention driven by each engagement's compliance profile `data_retention_days` +
`execution_region` (data residency).

## Deployment
- **Dev:** Docker Compose (engine + stores + control plane), matching upstream where possible.
- **Prod:** Kubernetes. Sandbox workloads on isolated node pools with strict NetworkPolicies.
- **Enterprise:** single-tenant / BYO-VPC / on-prem — PentAGI's two-node air-gap model is the
  starting point for isolating worker/execution from the control plane.

## Connectivity — reaching customer networks & clouds
A SaaS pentest platform must reach *into* customer environments. Do it securely and with the least
setup friction. Three methods, selected per engagement (managed as reusable assets in
Settings → Connections):

1. **RedCell Connector (default for internal networks).** A lightweight, containerized appliance the
   customer deploys inside their network with a one-line `docker run` + enrollment token (also OVA /
   AWS AMI / Azure & GCP images for in-VPC). It dials **outbound only** over **WireGuard + mTLS** — no
   inbound firewall changes, no exposed ports. It becomes the in-network execution point; the sandbox
   runs *through* it, and scope/egress is enforced **at the connector** too. One connector per
   segmented network; heartbeat + health surfaced in the UI.
2. **Cloud IAM delegation (for AWS/Azure/GCP).** Agentless for config/IAM/posture testing (prowler,
   scoutsuite, checkov): AWS cross-account **role + ExternalID**, Azure **workload-identity
   federation** or service principal, GCP **service account / WIF**. Prefer federation over long-lived
   keys. For in-VPC *network* testing, deploy a connector image inside the VPC.
3. **Site-to-site VPN / external egress.** IPsec/WireGuard S2S for orgs that require network-level; or
   plain platform egress for pure external assessments.

**Rules:** outbound-only by default; least-privilege grants; every connection scope-bound and audited;
credentials/tokens in the secret manager; a connection is an engagement-selectable asset, never a
global bypass of tenancy.

## Cross-cutting
- **Observability:** Langfuse (LLM analytics) + OpenTelemetry + Grafana (inherited); add infra
  metrics, sandbox egress dashboards, and audit-log shipping.
- **Secrets:** a real secret manager (Vault or cloud KMS). No provider keys or tenant secrets in env
  files or the repo.
- **CI gates:** SBOM + license scan (`docs/LICENSING.md`) and a sandbox-escape test suite must pass
  to deploy.
