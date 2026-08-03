/**
 * M4 acceptance: every operator command is scope-checked + governed; persistence is
 * off by default; higher-impact classes are HITL-gated. (Auditing + broker execution
 * are tested at the control-plane integration layer.)
 */
import { describe, expect, it } from 'vitest';
import { MODULES, governCommand, moduleForVerb } from './index.ts';
import type { ScopeEntry, AuthorizationRecord } from '@redcell/policy';

const SCOPE: ScopeEntry[] = [
  { kind: 'cidr', value: '10.88.12.226/32', in_scope: true },
  { kind: 'host', value: '10.88.12.31', in_scope: false },
];
const VALID_AUTH: AuthorizationRecord = {
  status: 'authorized',
  approver_name: 'Jane',
  signature: 'rc-hmac-sha256:abc',
  valid_from: '2026-01-01T00:00:00Z',
  valid_to: '2026-12-31T23:59:59Z',
};
const NOW = new Date('2026-07-21T12:00:00Z');

function base(command: string, over: Partial<Parameters<typeof governCommand>[0]> = {}) {
  return governCommand({
    command,
    sessionTarget: '10.88.12.226',
    scope: SCOPE,
    authorization: VALID_AUTH,
    allowedToolClasses: ['recon', 'scan', 'exploit', 'cred', 'postex'],
    now: NOW,
    ...over,
  });
}

describe('catalog', () => {
  it('every module has a class + broker + help', () => {
    for (const m of MODULES) {
      expect(m.actionClass).toBeTruthy();
      expect(m.broker).toBeTruthy();
      expect(m.help).toBeTruthy();
    }
  });
  it('persistence module is flagged persistence + gated', () => {
    const p = moduleForVerb('persistence')!;
    expect(p.isPersistence).toBe(true);
    expect(p.gated).toBe(true);
  });
});

describe('governCommand', () => {
  it('allows a recon enum command against an in-scope target', () => {
    const d = base('enum-smb');
    expect(d.allowed).toBe(true);
    expect(d.blocked).toBe(false);
    expect(d.gated).toBe(false);
    expect(d.actionClass).toBe('recon');
  });

  it('blocks an unknown command', () => {
    expect(base('rm-rf').blocked).toBe(true);
    expect(base('rm-rf').reason).toMatch(/unknown-command/);
  });

  it('blocks a command when the session target is out of scope', () => {
    const d = base('enum-smb', { sessionTarget: '10.88.12.31' });
    expect(d.blocked).toBe(true);
    expect(d.reason).toMatch(/scope:/);
  });

  it('blocks when there is no valid authorization', () => {
    const d = base('enum-smb', { authorization: null });
    expect(d.blocked).toBe(true);
    expect(d.reason).toMatch(/authorization:/);
  });

  it('gates a credential brute-force (HITL)', () => {
    const d = base('brute-smb');
    expect(d.allowed).toBe(true);
    expect(d.gated).toBe(true);
    expect(d.actionClass).toBe('cred');
  });

  it('gates a post-ex shell command and marks it needing a live broker', () => {
    const d = base('shell whoami');
    expect(d.gated).toBe(true);
    expect(d.requiresLiveSession).toBe(true);
    expect(d.broker).toBe('metasploit');
  });

  it('BLOCKS persistence by default (persistence stays off)', () => {
    const d = base('persistence');
    expect(d.blocked).toBe(true);
    expect(d.reason).toBe('persistence-disabled');
  });

  it('persistence remains gated even when explicitly enabled', () => {
    const d = base('persistence', { persistenceEnabled: true });
    expect(d.blocked).toBe(false);
    expect(d.gated).toBe(true); // never silent — always HITL
  });

  it('blocks a class the compliance profile disallows', () => {
    // A recon-only profile must block cred/postex commands.
    const d = base('brute-smb', { allowedToolClasses: ['recon', 'scan'] });
    expect(d.blocked).toBe(true);
    expect(d.reason).toMatch(/tool-class-not-permitted/);
  });

  it('help is always permitted and touches nothing', () => {
    const d = base('help', { authorization: null, scope: [] });
    expect(d.allowed).toBe(true);
    expect(d.blocked).toBe(false);
  });
});
