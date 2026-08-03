import { describe, it, expect } from 'vitest';
import {
  selectEngine,
  planEngagement,
  domainForEngagementType,
  narrateCommand,
  scrub,
  normalizeActivity,
} from './index.ts';

describe('capability routing', () => {
  it('maps engagement types to a primary domain', () => {
    expect(domainForEngagementType('External web application')).toBe('web-app');
    expect(domainForEngagementType('Internal network')).toBe('network');
    expect(domainForEngagementType('Cloud — AWS · Azure · GCP')).toBe('cloud');
    expect(domainForEngagementType('Full-scope red team')).toBe('red-team');
    expect(domainForEngagementType(null)).toBe('network');
  });

  it('gives network exploitation to the generalist by default', () => {
    const r = selectEngine({ key: 'exploit:network', domain: 'network', phase: 'exploit' }, {
      requireAdapterReady: false,
    });
    expect(r.owner?.id).toBe('pentagi');
  });

  it('hands a web-app validation task to the specialist when it clears the margin', () => {
    const r = selectEngine({ key: 'validate:web-app', domain: 'web-app', phase: 'validate' }, {
      requireAdapterReady: false,
    });
    // Strix (0.95) beats PentAGI (0.70) on web-app by well over the margin.
    expect(r.owner?.id).toBe('strix');
    expect(r.rationale.toLowerCase()).toContain('specialist');
  });

  it('never lets a C2 engine win a recon task', () => {
    const r = selectEngine({ key: 'recon:network', domain: 'network', phase: 'recon' }, {
      requireAdapterReady: false,
    });
    expect(r.owner?.kind).toBe('agentic');
  });

  it('routes post-exploitation to a session-capable C2 engine when enabled', () => {
    const r = selectEngine({ key: 'post-ex:network', domain: 'network', phase: 'post-ex' }, {
      requireAdapterReady: false,
    });
    // PentAGI also supports post-ex; a C2 owner is acceptable but must be session-capable.
    expect(['pentagi', 'metasploit', 'sliver']).toContain(r.owner?.id);
  });

  it('respects the compliance-allowed phases (no exploit when disallowed)', () => {
    const r = selectEngine({ key: 'exploit:web-app', domain: 'web-app', phase: 'exploit' }, {
      requireAdapterReady: false,
      allowedPhases: ['recon', 'scan'],
    });
    expect(r.owner).toBeNull();
  });

  it('supervised mode makes the pick non-overridable', () => {
    const r = selectEngine({ key: 'recon:web-app', domain: 'web-app', phase: 'recon' }, {
      requireAdapterReady: false,
      autonomy: 'supervised',
    });
    expect(r.overridable).toBe(false);
  });

  it('planEngagement assigns exactly one owner per included phase', () => {
    const plan = planEngagement('web-app', { requireAdapterReady: false });
    for (const step of plan.steps) expect(step.owner).not.toBeNull();
    // The narrative is tool-free by construction.
    expect(plan.narrative).not.toMatch(/pentagi|strix|nmap|metasploit/i);
  });

  it('defaults to only adapter-ready engines at dispatch time', () => {
    // With adapter-ready required, web-app validate falls back to the wired generalist.
    const r = selectEngine({ key: 'validate:web-app', domain: 'web-app', phase: 'validate' });
    expect(r.owner?.id).toBe('pentagi');
  });
});

describe('presentation normalizer (hide the tools)', () => {
  it('narrates commands by capability, never printing the command', () => {
    expect(narrateCommand("curl -X POST .../rest/user/login -d \"' OR 1=1--\"")).toMatch(/injection|access/i);
    expect(narrateCommand('nmap -sV 10.0.0.1')).toMatch(/mapping|services/i);
    expect(narrateCommand('meterpreter> getuid')).toMatch(/session/i);
  });

  it('scrubs every engine/tool token from prose', () => {
    const dirty = 'PentAGI flow 3 used nmap and sqlmap, then Strix validated via meterpreter';
    const clean = scrub(dirty);
    expect(clean).not.toMatch(/pentagi|nmap|sqlmap|strix|meterpreter/i);
  });

  it('normalizes a terminal event to a capability label with no raw command', () => {
    const out = normalizeActivity({ action: 'engine.terminal', subject: 'sqlmap -u http://x --batch' });
    expect(out.label).toBe('Testing injection surfaces');
    expect(out.detail).toBe('');
  });

  it('labels lifecycle events cleanly', () => {
    expect(normalizeActivity({ action: 'run.start', subject: 'x' }).label).toBe('Assessment started');
    expect(normalizeActivity({ action: 'engine.flow', subject: 'flow 3 (running)' }).label).toBe('Assessment engaged');
  });
});
