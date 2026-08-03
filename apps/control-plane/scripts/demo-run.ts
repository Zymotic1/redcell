/** One-off: seed a lab engagement, run governed recon, print findings, clean up. */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { starterProfile } from '@redcell/compliance';
import { serviceClient } from '../src/supabase.ts';
import { executeRun, resumeRun } from '../src/runs/executor.ts';
import { generateReport } from '../src/reports/generate.ts';

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') });
const svc = serviceClient();
const ORG = '00000000-0000-4000-f000-0000000000f1';
const CLIENT = '00000000-0000-4000-f000-00000000c1f1';
const ENG = '00000000-0000-4000-f000-0000000000e1';

async function main() {
  await svc.from('organizations').delete().eq('id', ORG);
  await svc.from('organizations').insert({ id: ORG, name: 'Demo', slug: 'demo-run' });
  await svc.from('clients').insert({ id: CLIENT, org_id: ORG, name: 'Lab' });
  await svc.from('engagements').insert({ id: ENG, org_id: ORG, client_id: CLIENT, name: 'Demo', status: 'active' });
  await svc.from('scope_targets').insert({ org_id: ORG, engagement_id: ENG, kind: 'cidr', value: '10.88.12.226/32', in_scope: true });
  await svc.from('authorizations').insert({
    org_id: ORG, engagement_id: ENG, status: 'authorized', approver_name: 'Approver',
    signature: 'attn:demo', valid_from: new Date(Date.now() - 86400000).toISOString(),
    valid_to: new Date(Date.now() + 30 * 86400000).toISOString(),
  });
  if (process.env.ANTHROPIC_API_KEY) {
    await svc.from('llm_settings').insert({ org_id: ORG, provider: 'anthropic', model: 'claude-haiku-4-5', mode: 'public' });
  }
  // Attach the PCI DSS compliance profile → compiled instruction + §6 report template.
  const pci = starterProfile('pci-dss')!;
  const { data: prof } = await svc.from('compliance_profiles').insert({ org_id: ORG, key: pci.key, name: pci.name, version: pci.version, data: pci, is_approved: true }).select('id').single();
  await svc.from('engagements').update({ profile_id: (prof as { id: string }).id }).eq('id', ENG);
  console.log(`compliance profile attached: ${pci.name}`);

  const { data: run } = await svc.from('runs').insert({ org_id: ORG, engagement_id: ENG, objective: 'Recon lab', status: 'queued' }).select('id').single();
  const runId = (run as { id: string }).id;
  console.log('recon phase…');
  await executeRun(runId);
  let { data: r1 } = await svc.from('runs').select('status').eq('id', runId).single();
  console.log(`  run status after recon: ${r1?.status}`);
  if (r1?.status === 'awaiting_approval') {
    const { data: gate } = await svc.from('audit_events').select('subject, meta').eq('action', 'hitl.request').contains('meta', { run_id: runId }).single();
    console.log(`  HITL GATE: ${(gate?.meta as { summary?: string })?.summary} (target ${gate?.subject})`);
    console.log('  → approving gated exploit…');
    await resumeRun(runId, true);
    const { data: r2 } = await svc.from('runs').select('status').eq('id', runId).single();
    console.log(`  run status after approval: ${r2?.status}`);
  }
  const { data: findings } = await svc.from('findings').select('severity, title, target').eq('run_id', runId);
  const order = ['critical', 'high', 'medium', 'low', 'info'];
  const sorted = (findings ?? []).sort((a, b) => order.indexOf(String(a.severity)) - order.indexOf(String(b.severity)));
  console.log(`\n=== ${sorted.length} findings ===`);
  for (const f of sorted) console.log(`  [${String(f.severity).toUpperCase().padEnd(8)}] ${f.title}  (${f.target})`);

  const { data: compileEvt } = await svc.from('audit_events').select('subject, meta').eq('action', 'compliance.compile').contains('meta', { run_id: runId }).maybeSingle();
  if (compileEvt) console.log(`\n  compliance.compile: ${compileEvt.subject} (hash ${(compileEvt.meta as { instruction_hash?: string })?.instruction_hash})`);

  console.log('\ngenerating compliance report…');
  const reportId = await generateReport(ORG, ENG);
  const { data: rep } = await svc.from('reports').select('title, content').eq('id', reportId).single();
  const content = rep?.content as { standard?: string; summary: string; sections: Array<{ title: string }> };
  console.log(`  ${rep?.title}`);
  console.log(`  Standard: ${content.standard}`);
  console.log(`  Mandated sections: ${content.sections.map((s) => s.title).join(' · ')}`);
  console.log(`  Executive summary: ${content.summary.slice(0, 220)}…`);

  await svc.from('organizations').delete().eq('id', ORG);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
