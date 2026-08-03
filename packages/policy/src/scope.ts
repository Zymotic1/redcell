/**
 * Scope matching — the first half of the trust core. Decides whether a concrete
 * target (IP, host, or URL) is inside an engagement's authorized scope.
 *
 * Rules:
 *   - Out-of-scope entries WIN (explicit deny beats any allow).
 *   - A target is allowed only if it matches at least one in-scope entry AND no
 *     out-of-scope entry.
 *   - Unknown/unparseable targets are denied (fail closed).
 *
 * This is policy-layer enforcement. It is mirrored, not replaced, by the sandbox
 * egress allowlist in infra/ — out-of-scope traffic must also be physically
 * impossible at the network layer (BUILD-PLAN M1 security test).
 */
export type ScopeKind = 'cidr' | 'domain' | 'url' | 'host';

export interface ScopeEntry {
  kind: ScopeKind;
  value: string;
  in_scope: boolean;
}

export interface ParsedTarget {
  raw: string;
  host: string; // hostname or IP literal
  ip?: string; // set when host is an IPv4 literal
  port?: number;
  url?: string; // normalized origin+path when the input was a URL
}

export interface ScopeDecision {
  allowed: boolean;
  reason: string;
  matched?: ScopeEntry;
}

// ── IPv4 helpers ───────────────────────────────────────────────────────────
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isIpv4(s: string): boolean {
  const m = IPV4_RE.exec(s);
  if (!m) return false;
  return m.slice(1).every((o) => Number(o) <= 255);
}

function ipv4ToInt(ip: string): number | null {
  const m = IPV4_RE.exec(ip);
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const o = Number(m[i]);
    if (o > 255) return null;
    n = n * 256 + o;
  }
  return n >>> 0;
}

/** Is `ip` within `cidr` (e.g. "10.88.12.0/24")? IPv4 only for now. */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [range, bitsRaw] = cidr.split('/');
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const ipInt = ipv4ToInt(ip);
  const rangeInt = ipv4ToInt(range ?? '');
  if (ipInt === null || rangeInt === null) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
  return (ipInt & mask) === (rangeInt & mask);
}

/** Parse a target string (IP, host, host:port, or URL) into structured form. Fail-closed on garbage. */
export function parseTarget(input: string): ParsedTarget | null {
  const raw = input.trim();
  if (!raw) return null;

  // URL form
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const host = u.hostname;
      const port = u.port ? Number(u.port) : undefined;
      return {
        raw,
        host,
        ip: isIpv4(host) ? host : undefined,
        port,
        url: `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`,
      };
    } catch {
      return null;
    }
  }

  // host:port or bare host/ip
  let host = raw;
  let port: number | undefined;
  const lastColon = raw.lastIndexOf(':');
  if (lastColon > 0 && !raw.includes('::')) {
    const maybePort = raw.slice(lastColon + 1);
    if (/^\d+$/.test(maybePort)) {
      host = raw.slice(0, lastColon);
      port = Number(maybePort);
    }
  }
  if (!host) return null;
  return { raw, host, ip: isIpv4(host) ? host : undefined, port };
}

function domainMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase();
  const d = domain.toLowerCase().replace(/^\*\./, '');
  return h === d || h.endsWith('.' + d);
}

function entryMatches(t: ParsedTarget, e: ScopeEntry): boolean {
  switch (e.kind) {
    case 'cidr':
      return t.ip != null && ipInCidr(t.ip, e.value);
    case 'host':
      return t.host.toLowerCase() === e.value.toLowerCase().replace(/:\d+$/, '');
    case 'domain':
      return domainMatches(t.host, e.value);
    case 'url': {
      if (!t.url) return false;
      const base = e.value.replace(/\/+$/, '');
      return t.url === base || t.url.startsWith(base + '/');
    }
    default:
      return false;
  }
}

/** Evaluate a target against scope entries. Out-of-scope denies; fail closed. */
export function evaluateScope(input: string, entries: ScopeEntry[]): ScopeDecision {
  const t = parseTarget(input);
  if (!t) return { allowed: false, reason: 'unparseable-target' };

  const denied = entries.find((e) => !e.in_scope && entryMatches(t, e));
  if (denied) return { allowed: false, reason: 'explicitly-out-of-scope', matched: denied };

  const allowed = entries.find((e) => e.in_scope && entryMatches(t, e));
  if (allowed) return { allowed: true, reason: 'in-scope', matched: allowed };

  return { allowed: false, reason: 'not-in-scope' };
}

/** An engagement has usable scope if it has at least one in-scope entry. */
export function hasDefinedScope(entries: ScopeEntry[]): boolean {
  return entries.some((e) => e.in_scope);
}
