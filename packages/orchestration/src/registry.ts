/**
 * Engine Capability Registry — data, not code. Each engine (agentic framework or C2
 * broker) declares what it is best at. Adding an engine = adding an entry here + an
 * adapter; the Conductor's routing logic never changes. See docs/ORCHESTRATION.md.
 */

export type Domain = 'web-app' | 'network' | 'cloud' | 'mobile' | 'red-team';
export type Phase = 'recon' | 'scan' | 'exploit' | 'validate' | 'post-ex' | 'report';
export type EngineKind = 'agentic' | 'c2';
export type EngineId = 'pentagi' | 'strix' | 'metasploit' | 'sliver' | 'mythic';

export interface EngineCapability {
  id: EngineId;
  /** Internal name — shown ONLY in admin Settings, never in operator surfaces. */
  name: string;
  kind: EngineKind;
  license: string;
  /** Copyleft engines run out-of-process and are never linked into the core. */
  isolated: boolean;
  domains: Domain[];
  phases: Phase[];
  /** Per-domain strength 0..1 (how good this engine is in that domain). */
  strength: Partial<Record<Domain, number>>;
  /** C2/post-ex owners need a live session handed to them first. */
  requiresLiveSession: boolean;
  /** Whether the engine is wired to a working adapter today (vs. registry-declared). */
  adapterReady: boolean;
  /** One-line capability blurb for the admin Agent-Engines panel. */
  blurb: string;
}

/**
 * The default firm registry. Strengths are deliberately conservative: PentAGI is a
 * strong generalist (owns the seams + anything with no clear specialist); specialists
 * only win where they are materially better (Strix on web-app, C2 on post-ex).
 */
export const ENGINES: EngineCapability[] = [
  {
    id: 'pentagi',
    name: 'PentAGI',
    kind: 'agentic',
    license: 'MIT',
    isolated: false,
    domains: ['network', 'web-app', 'cloud', 'mobile', 'red-team'],
    phases: ['recon', 'scan', 'exploit', 'validate', 'post-ex', 'report'],
    strength: { network: 0.9, 'web-app': 0.7, cloud: 0.75, mobile: 0.7, 'red-team': 0.85 },
    requiresLiveSession: false,
    adapterReady: true,
    blurb: 'Generalist orchestrator — network, multi-domain, recon, knowledge graph.',
  },
  {
    id: 'strix',
    name: 'Strix',
    kind: 'agentic',
    license: 'Apache-2.0',
    isolated: false,
    domains: ['web-app'],
    phases: ['recon', 'scan', 'exploit', 'validate', 'report'],
    // Specialist: crawl → inject → validate (prove, kill false positives) → report.
    strength: { 'web-app': 0.95 },
    requiresLiveSession: false,
    adapterReady: false,
    blurb: 'Web-app specialist — mapper → injection → validator → reporter.',
  },
  {
    id: 'metasploit',
    name: 'Metasploit',
    kind: 'c2',
    license: 'BSD-3',
    isolated: false,
    domains: ['network', 'web-app', 'red-team'],
    phases: ['exploit', 'post-ex'],
    strength: { network: 0.85, 'web-app': 0.6, 'red-team': 0.8 },
    requiresLiveSession: true,
    adapterReady: false,
    blurb: 'Exploitation + post-ex modules; Meterpreter sessions.',
  },
  {
    id: 'sliver',
    name: 'Sliver',
    kind: 'c2',
    license: 'GPL-3.0',
    isolated: true,
    domains: ['network', 'red-team'],
    phases: ['post-ex'],
    strength: { network: 0.8, 'red-team': 0.85 },
    requiresLiveSession: true,
    adapterReady: false,
    blurb: 'Modern implants (mTLS/DNS/HTTPS); isolated behind gRPC (copyleft).',
  },
  {
    id: 'mythic',
    name: 'Mythic',
    kind: 'c2',
    license: 'BSD-3',
    isolated: true,
    domains: ['red-team'],
    phases: ['post-ex'],
    strength: { 'red-team': 0.75 },
    requiresLiveSession: true,
    adapterReady: false,
    blurb: 'GraphQL C2 with Docker agents; matches the container model.',
  },
];

export function engineById(id: EngineId): EngineCapability | undefined {
  return ENGINES.find((e) => e.id === id);
}

/** Map an engagement `type` string (from the wizard) to a primary domain. */
export function domainForEngagementType(type: string | null | undefined): Domain {
  const t = (type ?? '').toLowerCase();
  if (t.includes('web')) return 'web-app';
  if (t.includes('cloud')) return 'cloud';
  if (t.includes('mobile')) return 'mobile';
  if (t.includes('red team') || t.includes('red-team') || t.includes('full-scope')) return 'red-team';
  return 'network';
}
