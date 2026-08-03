/**
 * Session brokers. The broker abstraction lets the governed Sessions layer drive
 * different C2/enumeration backends behind one interface.
 *
 * LICENSE BOUNDARY (BUILD-PLAN M4): Metasploit is BSD and brokered first. Sliver is
 * GPL and is ONLY ever reached as an out-of-process gRPC service — no Sliver code is
 * imported into this repo (enforced by test/license-boundary.test.ts). RedCell itself
 * never executes tests: the former in-process "local" broker has been retired in favour
 * of PentAGI-driven sessions (runs/pentagi.ts).
 */
import type { SessionModule } from '@redcell/sessions';
import type { ScopeEntry } from '@redcell/policy';

export interface BrokerExecResult {
  ok: boolean;
  output: string;
}

export interface SessionBroker {
  kind: string;
  available(): boolean;
  /** target is host or host:port; scope guards egress fail-closed. */
  exec(target: string, mod: SessionModule, scope: ScopeEntry[]): Promise<BrokerExecResult>;
}

// The former in-process "local" broker (which ran nmap NSE directly in THIS process) has been
// RETIRED: RedCell must never execute tests itself. Sessions now run through PentAGI (the only
// executor) via runs/pentagi.ts dispatchExploitFlow + relayToFlow; C2 uses out-of-process tested
// tools only (Metasploit BSD / Sliver GPL). See sessions/service.ts.

/**
 * Metasploit broker (BSD). Talks to an external msfrpcd over the network if
 * MSF_RPC_URL is configured — never links Metasploit into this process.
 */
export function metasploitBroker(): SessionBroker {
  const url = process.env.MSF_RPC_URL;
  return {
    kind: 'metasploit',
    available: () => !!url,
    async exec(_target, mod) {
      if (!url) {
        return {
          ok: false,
          output:
            `Metasploit broker not configured (set MSF_RPC_URL to a msfrpcd endpoint). ` +
            `Module ${mod.module} requires a live C2 session.`,
        };
      }
      // Real integration point: POST to the external msfrpcd. Out-of-process only.
      return { ok: false, output: `Metasploit RPC call for ${mod.module} not yet implemented.` };
    },
  };
}

/**
 * Sliver broker (GPL). Reached ONLY as an out-of-process gRPC service at
 * SLIVER_GRPC_URL. No Sliver code is imported here — the GPL boundary is the
 * network socket, keeping the resale-path core free of GPL symbols.
 */
export function sliverBroker(): SessionBroker {
  const url = process.env.SLIVER_GRPC_URL;
  return {
    kind: 'sliver',
    available: () => !!url,
    async exec(_target, mod) {
      return {
        ok: false,
        output: url
          ? `Sliver gRPC call for ${mod.module} not yet implemented (out-of-process only).`
          : `Sliver broker not configured (set SLIVER_GRPC_URL). GPL C2 runs out-of-process only.`,
      };
    },
  };
}

export function brokerFor(kind: string): SessionBroker {
  if (kind === 'metasploit') return metasploitBroker();
  if (kind === 'sliver') return sliverBroker();
  // No in-process executor exists any more. Anything else (incl. the retired 'local') is
  // invalid — PentAGI sessions are handled in sessions/service.ts, never via a broker.
  throw new Error(`no in-process broker for '${kind}'; PentAGI sessions run through the engine`);
}
