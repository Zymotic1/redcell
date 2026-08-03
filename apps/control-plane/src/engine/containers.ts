/**
 * Flow container teardown. PentAGI spawns a sandboxed Kali container per flow named
 * `pentagi-terminal-<flowId>` (and any `pentagi-terminal-<flowId>-*` helpers). PentAGI
 * does NOT reliably remove these when a flow ends, so when an operator pauses/stops a
 * run we force-remove them here — this is the "ensure all backend containers are
 * properly terminated" guarantee. Best-effort: a docker failure is reported, never thrown.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface TeardownResult {
  removed: string[];
  error?: string;
}

/**
 * Read the agent's own findings/inventory/report files out of a flow's LIVE sandbox
 * container. PentAGI agents routinely write their real findings to files under /work
 * (e.g. notes/vuln_shortlist.md, service_inventory.tsv) while their streamed reports are
 * only process summaries — so those findings never reach the engine's report/task API and
 * the extractor sees nothing. When the container is still up (during and shortly after a
 * run), pulling those files gives the extractor the actual vulnerabilities. Best-effort:
 * returns '' if docker is unavailable, the container is gone, or nothing matches. This is
 * READ-ONLY data collection (cat of result files) — never test execution.
 */
export async function readFlowWorkFiles(flowId: string | null | undefined): Promise<string> {
  if (!flowId) return '';
  const container = `pentagi-terminal-${flowId}`;
  const script =
    "for f in $(find /work -type f \\( -iname '*finding*' -o -iname '*shortlist*' -o -iname '*vuln*' " +
    "-o -iname '*inventory*' -o -iname '*approval*' -o -iname '*report*' -o -iname '*prioriti*' \\) " +
    '2>/dev/null | head -30); do echo "===== FILE: $f ====="; head -c 14000 "$f" 2>/dev/null; echo; done';
  try {
    const { stdout } = await execFileAsync('docker', ['exec', container, 'sh', '-c', script], {
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return (stdout || '').slice(0, 90_000);
  } catch {
    return '';
  }
}

/** Force-remove every container belonging to a PentAGI flow. */
export async function terminateFlowContainers(flowId: string | null | undefined): Promise<TeardownResult> {
  if (!flowId) return { removed: [] };
  try {
    // List all container names, then match this flow EXACTLY (avoids flow "14" hitting "140").
    const { stdout } = await execFileAsync('docker', ['ps', '-a', '--format', '{{.Names}}'], {
      timeout: 30_000,
    });
    const prefix = `pentagi-terminal-${flowId}`;
    const targets = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((n) => n === prefix || n.startsWith(`${prefix}-`));
    if (targets.length === 0) return { removed: [] };
    await execFileAsync('docker', ['rm', '-f', ...targets], { timeout: 60_000 });
    return { removed: targets };
  } catch (e) {
    return { removed: [], error: (e as Error).message };
  }
}
