/**
 * Network discovery — find active machines on a range so the operator can select
 * which to include in an engagement's scope (prototype "discovery" flow). This runs
 * BEFORE scope is set, so it's an explicit, role-gated, audited action bounded to a
 * sane range size; it is a light host-liveness sweep + service fingerprint, never an
 * attack. Egress is still the operator's responsibility — the range is what they type.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);

export interface DiscoveredService {
  port: number;
  service?: string;
  product?: string;
}
export interface DiscoveredHost {
  ip: string;
  up: boolean;
  hostname?: string;
  services: DiscoveredService[];
}

const CIDR_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;

/** Validate + bound the range: IPv4 CIDR, prefix ≥ /24 (≤ 256 hosts) to keep it sane. */
export function validateRange(cidr: string): { ok: boolean; reason?: string } {
  const m = CIDR_RE.exec(cidr.trim());
  if (!m) return { ok: false, reason: 'not an IPv4 CIDR (e.g. 10.88.12.224/29)' };
  if (m.slice(1, 5).some((o) => Number(o) > 255)) return { ok: false, reason: 'invalid octet' };
  const bits = Number(m[5]);
  if (bits < 24 || bits > 32) return { ok: false, reason: 'range must be between /24 and /32' };
  return { ok: true };
}

const DISCOVERY_PORTS = [22, 80, 139, 443, 445, 3000, 3001, 3306, 8080, 32768, 32769, 32770];

/**
 * Discover live hosts on a CIDR. Ping/ARP sweep + SYN to common ports (many hosts
 * block ICMP), then a light service fingerprint on the hosts that are up.
 */
export async function discoverHosts(cidr: string): Promise<DiscoveredHost[]> {
  const check = validateRange(cidr);
  if (!check.ok) throw new Error(`invalid range: ${check.reason}`);

  // Host liveness: -sn (no port scan) + SYN probes to common ports to catch ICMP-blockers.
  const { stdout: sweep } = await execFileP(
    'nmap',
    ['-sn', '-PS22,80,443,3000,3306,8080', '-PE', '--host-timeout', '30s', '-oG', '-', cidr],
    { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
  );
  const live: string[] = [];
  for (const line of sweep.split('\n')) {
    const m = /^Host:\s+(\d+\.\d+\.\d+\.\d+).*Status:\s+Up/.exec(line);
    if (m) live.push(m[1]!);
  }

  const hosts: DiscoveredHost[] = [];
  // Fingerprint services on the live hosts (cap to avoid a huge sweep).
  for (const ip of live.slice(0, 32)) {
    const services: DiscoveredService[] = [];
    try {
      const { stdout } = await execFileP(
        'nmap',
        ['-Pn', '-sV', '--version-intensity', '2', '-p', DISCOVERY_PORTS.join(','), '--host-timeout', '60s', '-oG', '-', ip],
        { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
      );
      const portsLine = stdout.split('\n').find((l) => l.includes('Ports:'));
      const section = portsLine?.split('Ports:')[1] ?? '';
      for (const entry of section.split(',')) {
        const f = entry.trim().split('/');
        if (f[1] === 'open') {
          services.push({ port: Number(f[0]), service: f[4] || undefined, product: (f[6] || '').split(' ')[0] || undefined });
        }
      }
    } catch {
      /* fingerprint best-effort */
    }
    hosts.push({ ip, up: true, services });
  }
  return hosts;
}
