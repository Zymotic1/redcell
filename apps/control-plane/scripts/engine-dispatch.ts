/**
 * Proves the compile boundary: control-plane compiles a governed mission and
 * dispatches it to the reused PentAGI engine via createFlow. Creates a real flow,
 * confirms it is accepted + running, samples logs, then stops it (so we don't run a
 * full expensive pentest just to verify wiring).
 * Usage: pnpm --filter @redcell/control-plane exec tsx scripts/engine-dispatch.ts
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { compileProfile, starterProfile } from '@redcell/compliance';
import {
  createFlow,
  engineConfigured,
  getFlow,
  getFlowLogs,
  stopFlow,
  toModelProvider,
} from '../src/engine/client.ts';

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') });

async function main() {
  if (!engineConfigured()) {
    console.error('Engine not configured (ENGINE_GRAPHQL_URL / ENGINE_API_TOKEN in .env).');
    process.exit(1);
  }

  // Compile a real governed mission (NIST 800-115) scoped to the lab host only.
  const profile = starterProfile('nist-800-115')!;
  const compiled = compileProfile(profile, {
    engagementName: 'Engine Dispatch Verification',
    scopeInScope: ['10.88.12.226/32'],
    scopeOutOfScope: ['10.88.12.31'],
    budgetTokens: null,
  });
  const mission =
    compiled.systemInstruction +
    '\n\nBegin with reconnaissance and service enumeration of the single in-scope host only.';

  const provider = toModelProvider('anthropic');
  console.log(`Dispatching flow to PentAGI (provider=${provider}, instruction hash=${compiled.instructionHash})…`);
  const flow = await createFlow(provider, mission);
  console.log(`  flow created: id=${flow.id} status=${flow.status} title="${flow.title}"`);

  // Sample the flow a few times to confirm PentAGI is actually working it.
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const f = await getFlow(flow.id);
    const logs = await getFlowLogs(flow.id);
    console.log(`  [t+${(i + 1) * 4}s] status=${f.status} logs=${logs.length}`);
    if (logs.length) console.log(`    last: ${logs[logs.length - 1]!.text.slice(0, 120)}`);
  }

  console.log('Stopping flow (verification only)…');
  await stopFlow(flow.id);
  const final = await getFlow(flow.id);
  console.log(`  final status: ${final.status}`);
  console.log('OK — the control plane dispatched a governed flow to the reused PentAGI engine.');
}

main().catch((e) => {
  console.error('dispatch failed:', e.message);
  process.exit(1);
});
