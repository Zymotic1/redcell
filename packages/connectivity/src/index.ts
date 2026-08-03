/**
 * Connectivity governance (M5). Two connector families:
 *   1. RedCell Connector — an OUTBOUND reverse tunnel a customer runs inside their
 *      network. It dials RedCell (no inbound port is ever opened toward the
 *      customer), and its egress is bounded by engagement scope ("egress-as-scope
 *      at the connector").
 *   2. Cloud IAM connectors — AWS role+ExternalID / Azure WIF / GCP SA, granted
 *      read/least-privilege only.
 * Pure logic — browser + node safe. The WireGuard/mTLS + cloud-SDK plumbing lives
 * in the control-plane/infra adapters; this is the governance that bounds them.
 */
import { evaluateScope, ipInCidr, parseTarget, type ScopeEntry } from '@redcell/policy';

export type ConnectorKind = 'connector' | 'aws' | 'azure' | 'gcp';
export type ConnectorStatus = 'pending' | 'enrolled' | 'offline';
export type CloudAccessLevel = 'read' | 'write' | 'admin';

export interface NetworkConnector {
  id: string;
  name: string;
  status: ConnectorStatus;
  /** Customer network segments this connector fronts (CIDRs). */
  allowedCidrs: string[];
}

export interface EnrollmentDescriptor {
  connectorId: string;
  /** Always an outbound reverse tunnel — the agent dials out; nothing dials in. */
  mode: 'outbound-reverse-tunnel';
  transport: 'wireguard+mtls';
  relay: string;
  /** INVARIANT: empty. No inbound port is ever opened toward the customer network. */
  inboundPorts: number[];
  /** One-line enrollment the customer runs inside their network. */
  oneLiner: string;
}

export interface CloudGrant {
  provider: 'aws' | 'azure' | 'gcp';
  access: CloudAccessLevel;
  /** Requested IAM actions/permissions. */
  permissions: string[];
  /** AWS: { roleArn, externalId }; Azure: { wifIssuer }; GCP: { serviceAccount }. */
  binding: Record<string, string>;
}

export interface Decision {
  allowed: boolean;
  reason: string;
}

/** Build an outbound-only enrollment descriptor. The invariant: no inbound ports. */
export function buildEnrollment(
  connectorId: string,
  relay: string,
  token: string,
): EnrollmentDescriptor {
  return {
    connectorId,
    mode: 'outbound-reverse-tunnel',
    transport: 'wireguard+mtls',
    relay,
    inboundPorts: [], // outbound-only — never any inbound listener toward the customer
    oneLiner: `curl -fsSL ${relay.replace(/\/+$/, '')}/enroll/${token} | sh`,
  };
}

/** Effective reachable set through a connector = engagement scope ∩ connector CIDRs. */
export function effectiveConnectorScope(connector: NetworkConnector, scope: ScopeEntry[]): string[] {
  const inScopeCidrs = scope
    .filter((s) => s.in_scope && s.kind === 'cidr')
    .map((s) => s.value);
  // Keep connector CIDRs that overlap an in-scope CIDR (or equal it). Simplified:
  // a connector CIDR is usable if its base IP is within some in-scope CIDR, or vice-versa.
  return connector.allowedCidrs.filter((cc) => {
    const ccBase = cc.split('/')[0] ?? '';
    return inScopeCidrs.some((sc) => ipInCidr(ccBase, sc) || ipInCidr(sc.split('/')[0] ?? '', cc));
  });
}

/**
 * Egress-as-scope AT THE CONNECTOR. A target is reachable through a connector only
 * if it is (a) in the engagement scope AND (b) inside one of the connector's CIDRs.
 * Fail-closed on both.
 */
export function connectorAllowsTarget(
  target: string,
  connector: NetworkConnector,
  scope: ScopeEntry[],
): Decision {
  const scopeDecision = evaluateScope(target, scope);
  if (!scopeDecision.allowed) return { allowed: false, reason: `scope:${scopeDecision.reason}` };

  const parsed = parseTarget(target);
  const ip = parsed?.ip;
  if (!ip) return { allowed: false, reason: 'connector-requires-ip-target' };

  const inConnector = connector.allowedCidrs.some((c) => ipInCidr(ip, c));
  if (!inConnector) return { allowed: false, reason: 'outside-connector-network' };
  return { allowed: true, reason: 'reachable-through-connector' };
}

// Heuristic write/admin markers — anything not clearly read-only is rejected.
const NON_READ = /(put|post|create|delete|update|modify|write|attach|detach|admin|assume.*\*|:\*$|^\*$|\*:\*)/i;
const READ_MARKERS = /(get|list|describe|read|head|view|select)/i;

/** A cloud grant must be read / least-privilege. Reject write/admin/wildcard. */
export function validateCloudGrant(grant: CloudGrant): Decision {
  if (grant.access !== 'read') return { allowed: false, reason: `access-not-read:${grant.access}` };
  if (grant.permissions.length === 0) return { allowed: false, reason: 'no-permissions' };
  for (const p of grant.permissions) {
    if (p === '*' || p.endsWith(':*') || p === '*:*') {
      return { allowed: false, reason: `wildcard-permission:${p}` };
    }
    if (NON_READ.test(p)) return { allowed: false, reason: `non-read-permission:${p}` };
    if (!READ_MARKERS.test(p)) return { allowed: false, reason: `unrecognized-permission:${p}` };
  }
  // Provider-specific binding sanity.
  if (grant.provider === 'aws' && !grant.binding.externalId) {
    return { allowed: false, reason: 'aws-requires-external-id' };
  }
  return { allowed: true, reason: 'read-least-privilege' };
}
