/**
 * Egress cage — turn an engagement's scope into a network-layer allowlist so that
 * out-of-scope egress is *physically impossible*, not merely policy-checked. This module
 * is pure (no DNS/I-O): it emits the allowlist + an nftables ruleset that a Linux host
 * (optionally under a gVisor/Kata runtime) applies to the engine's sandbox network
 * namespace. Domain names are surfaced separately because they must be resolved at deploy
 * time by a DNS-aware layer. See docs/PHASE-C-INFRA.md.
 */
import { isIpv4, parseTarget, type ScopeEntry } from './scope.ts';

export interface EgressAllowlist {
  /** Literal CIDRs / host IPs (/32) egress is permitted to. */
  cidrs: string[];
  /** Domains/hostnames permitted — resolved to IPs at deploy time (DNS-aware layer). */
  domains: string[];
  /** Explicit out-of-scope entries that must be dropped even if inside an allowed CIDR. */
  exclusions: string[];
}

/** Build the allowlist from scope. In-scope hosts become /32s; domains are surfaced apart. */
export function buildEgressAllowlist(scope: ScopeEntry[]): EgressAllowlist {
  const cidrs = new Set<string>();
  const domains = new Set<string>();
  const exclusions: string[] = [];

  for (const e of scope) {
    const parsed = parseTarget(e.value);
    const host = parsed?.host ?? e.value;
    if (!e.in_scope) {
      // Out-of-scope: record the concrete host/CIDR to deny explicitly.
      exclusions.push(host);
      continue;
    }
    if (e.kind === 'cidr') cidrs.add(e.value.trim());
    else if (parsed?.ip) cidrs.add(`${parsed.ip}/32`);
    else if (isIpv4(host)) cidrs.add(`${host}/32`);
    else domains.add(host);
  }

  return {
    cidrs: [...cidrs].sort(),
    domains: [...domains].sort(),
    exclusions: [...new Set(exclusions)].sort(),
  };
}

export interface NftablesOptions {
  /** Table/chain name prefix. */
  name?: string;
  /** DNS resolver the sandbox may reach (so domain scope can be resolved). */
  dnsResolver?: string;
  /** Resolved IPs for `domains` (from a deploy-time DNS lookup). */
  resolvedDomainIps?: string[];
}

/**
 * Render an nftables ruleset that DROPS all egress by default and permits only the
 * allowlist. Applied to the sandbox netns, out-of-scope packets never leave. Exclusions
 * are dropped ahead of the allow rules so a carved-out host inside an allowed CIDR is
 * still blocked.
 */
export function renderNftables(a: EgressAllowlist, opts: NftablesOptions = {}): string {
  const name = opts.name ?? 'redcell_cage';
  const allowIps = [...a.cidrs, ...(opts.resolvedDomainIps ?? []).map((ip) => (ip.includes('/') ? ip : `${ip}/32`))];
  const L: string[] = [];
  L.push(`# RedCell egress cage — generated from engagement scope. Default-drop egress.`);
  L.push(`# Apply to the engine sandbox network namespace. Out-of-scope egress is dropped at L3.`);
  L.push(`table inet ${name} {`);
  L.push(`  chain egress {`);
  L.push(`    type filter hook output priority 0; policy drop;`);
  L.push(`    ct state established,related accept`);
  L.push(`    oif "lo" accept`);
  if (opts.dnsResolver) L.push(`    ip daddr ${opts.dnsResolver} udp dport 53 accept   # scoped DNS`);
  for (const ex of a.exclusions) {
    const cidr = ex.includes('/') ? ex : isIpv4(ex) ? `${ex}/32` : null;
    if (cidr) L.push(`    ip daddr ${cidr} drop                 # explicit out-of-scope exclusion`);
  }
  for (const cidr of allowIps) L.push(`    ip daddr ${cidr} accept               # in-scope`);
  L.push(`    # everything else: dropped by policy`);
  L.push(`  }`);
  L.push(`}`);
  if (a.domains.length && !(opts.resolvedDomainIps?.length)) {
    L.push(``);
    L.push(`# NOTE: resolve these in-scope domains at deploy time and pass their IPs as`);
    L.push(`# resolvedDomainIps so they become allow rules: ${a.domains.join(', ')}`);
  }
  return L.join('\n');
}
