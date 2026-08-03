/**
 * M5 governance acceptance: connector enrollment is outbound-only (no inbound port),
 * egress-as-scope is enforced at the connector, and cloud grants are read/least-privilege.
 */
import { describe, expect, it } from 'vitest';
import type { ScopeEntry } from '@redcell/policy';
import {
  buildEnrollment,
  connectorAllowsTarget,
  effectiveConnectorScope,
  validateCloudGrant,
  type CloudGrant,
  type NetworkConnector,
} from './index.ts';

const connector: NetworkConnector = {
  id: 'c1',
  name: 'lab-connector',
  status: 'enrolled',
  allowedCidrs: ['10.88.12.0/24'],
};
const scope: ScopeEntry[] = [
  { kind: 'cidr', value: '10.88.12.0/24', in_scope: true },
  { kind: 'host', value: '10.88.12.31', in_scope: false },
];

describe('enrollment is outbound-only', () => {
  it('has no inbound ports and a reverse-tunnel one-liner', () => {
    const e = buildEnrollment('c1', 'https://relay.redcell.io', 'tok123');
    expect(e.mode).toBe('outbound-reverse-tunnel');
    expect(e.inboundPorts).toEqual([]); // the invariant
    expect(e.transport).toBe('wireguard+mtls');
    expect(e.oneLiner).toContain('relay.redcell.io/enroll/tok123');
  });
});

describe('egress-as-scope at the connector', () => {
  it('allows an in-scope host inside the connector network', () => {
    expect(connectorAllowsTarget('10.88.12.226', connector, scope).allowed).toBe(true);
  });
  it('blocks an out-of-scope host even if inside the connector network', () => {
    const d = connectorAllowsTarget('10.88.12.31', connector, scope);
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/scope:/);
  });
  it('blocks an in-scope host OUTSIDE the connector network', () => {
    const wide: ScopeEntry[] = [{ kind: 'cidr', value: '10.0.0.0/8', in_scope: true }];
    const d = connectorAllowsTarget('10.99.0.5', connector, wide);
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('outside-connector-network');
  });
  it('effective scope = connector CIDRs ∩ engagement scope', () => {
    expect(effectiveConnectorScope(connector, scope)).toEqual(['10.88.12.0/24']);
  });
});

describe('cloud grant read/least-privilege', () => {
  it('accepts a read-only AWS grant with an external id', () => {
    const g: CloudGrant = {
      provider: 'aws',
      access: 'read',
      permissions: ['ec2:DescribeInstances', 's3:ListBucket', 'iam:GetRole'],
      binding: { roleArn: 'arn:aws:iam::123:role/r', externalId: 'x-123' },
    };
    expect(validateCloudGrant(g).allowed).toBe(true);
  });
  it('rejects write/admin permissions', () => {
    const g: CloudGrant = {
      provider: 'aws',
      access: 'read',
      permissions: ['s3:PutObject'],
      binding: { externalId: 'x' },
    };
    expect(validateCloudGrant(g).allowed).toBe(false);
    expect(validateCloudGrant(g).reason).toMatch(/non-read/);
  });
  it('rejects wildcard permissions', () => {
    const g: CloudGrant = { provider: 'aws', access: 'read', permissions: ['*'], binding: { externalId: 'x' } };
    expect(validateCloudGrant(g).reason).toMatch(/wildcard/);
  });
  it('rejects access level != read', () => {
    const g: CloudGrant = { provider: 'gcp', access: 'admin', permissions: ['storage.objects.get'], binding: {} };
    expect(validateCloudGrant(g).reason).toMatch(/access-not-read/);
  });
  it('requires an external id for AWS (confused-deputy protection)', () => {
    const g: CloudGrant = { provider: 'aws', access: 'read', permissions: ['ec2:DescribeInstances'], binding: {} };
    expect(validateCloudGrant(g).reason).toBe('aws-requires-external-id');
  });
});
