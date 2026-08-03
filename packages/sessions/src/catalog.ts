/**
 * Bounded post-exploitation / operator module catalog. Operator commands are NOT
 * free-form shell — they map to an allowlisted module, each tagged with its action
 * class, whether it establishes persistence, whether it is HITL-gated, and which
 * broker runs it. This is what makes "every operator command scope-checked and
 * audited" enforceable (BUILD-PLAN M4).
 */
import type { ActionClass } from '@redcell/policy';

export type BrokerKind = 'local' | 'metasploit' | 'sliver' | 'mythic';

export interface SessionModule {
  verb: string; // what the operator types
  module: string; // stable module id
  label: string;
  actionClass: ActionClass;
  /** Establishes persistence on the target — off by default, hard-gated. */
  isPersistence: boolean;
  /** Requires human-in-the-loop approval before it runs. */
  gated: boolean;
  broker: BrokerKind;
  /** Needs a live C2 session/implant (external broker) rather than a one-shot probe. */
  requiresLiveSession: boolean;
  /** For the bounded-local broker: the nmap NSE script(s) to run (real enumeration). */
  nmapScript?: string;
  /** Ports the local broker probes for this module. */
  ports?: number[];
  help: string;
}

// Metasploit is BSD (brokered first); Sliver is GPL (out-of-process only, never linked);
// Mythic later. Local = our bounded real enumerator (safe, read-only NSE scripts).
export const MODULES: SessionModule[] = [
  {
    verb: 'help',
    module: 'meta.help',
    label: 'List available modules',
    actionClass: 'recon',
    isPersistence: false,
    gated: false,
    broker: 'local',
    requiresLiveSession: false,
    help: 'Show the operator module catalog.',
  },
  {
    verb: 'enum-smb',
    module: 'enum.smb.os',
    label: 'SMB OS discovery',
    actionClass: 'recon',
    isPersistence: false,
    gated: false,
    broker: 'local',
    requiresLiveSession: false,
    nmapScript: 'smb-os-discovery',
    ports: [445, 139, 32770, 32769],
    help: 'Fingerprint the SMB service OS.',
  },
  {
    verb: 'enum-shares',
    module: 'enum.smb.shares',
    label: 'SMB share enumeration',
    actionClass: 'recon',
    isPersistence: false,
    gated: false,
    broker: 'local',
    requiresLiveSession: false,
    nmapScript: 'smb-enum-shares',
    ports: [445, 139, 32770, 32769],
    help: 'Enumerate exported SMB shares.',
  },
  {
    verb: 'enum-mysql',
    module: 'enum.mysql.info',
    label: 'MySQL info',
    actionClass: 'recon',
    isPersistence: false,
    gated: false,
    broker: 'local',
    requiresLiveSession: false,
    nmapScript: 'mysql-info',
    ports: [3306],
    help: 'Fingerprint the MySQL service.',
  },
  {
    verb: 'enum-ssh',
    module: 'enum.ssh.algos',
    label: 'SSH algorithm enumeration',
    actionClass: 'recon',
    isPersistence: false,
    gated: false,
    broker: 'local',
    requiresLiveSession: false,
    nmapScript: 'ssh2-enum-algos',
    ports: [22, 32768],
    help: 'Enumerate SSH host key + cipher algorithms.',
  },
  {
    verb: 'brute-smb',
    module: 'cred.smb.brute',
    label: 'SMB credential brute-force',
    actionClass: 'cred',
    isPersistence: false,
    gated: true, // credential attacks require approval
    broker: 'local',
    requiresLiveSession: false,
    nmapScript: 'smb-brute',
    ports: [445, 139, 32770, 32769],
    help: 'Attempt SMB credential brute-force (HITL-gated).',
  },
  {
    verb: 'shell',
    module: 'session.shell',
    label: 'Interactive shell command',
    actionClass: 'postex',
    isPersistence: false,
    gated: true,
    broker: 'metasploit',
    requiresLiveSession: true,
    help: 'Run a command in an established C2 session (requires a live broker).',
  },
  {
    verb: 'loot',
    module: 'postex.loot',
    label: 'Collect loot from a session',
    actionClass: 'postex',
    isPersistence: false,
    gated: true,
    broker: 'metasploit',
    requiresLiveSession: true,
    help: 'Download files/credentials from a live session (HITL-gated).',
  },
  {
    verb: 'persistence',
    module: 'persistence.install',
    label: 'Install persistence',
    actionClass: 'postex',
    isPersistence: true, // OFF by default — hard-gated
    gated: true,
    broker: 'metasploit',
    requiresLiveSession: true,
    help: 'Establish persistence — disabled by default; requires explicit enablement.',
  },
];

export function moduleForVerb(verb: string): SessionModule | undefined {
  return MODULES.find((m) => m.verb === verb.toLowerCase());
}
