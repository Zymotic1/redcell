import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const __d = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__d, '../../../.env') });
const { serviceClient } = await import('../src/supabase.ts');
const { resumeRun } = await import('../src/runs/executor.ts');
const { syncFindings } = await import('../src/runs/pentagi.ts');
const { getFlow, getFlowLogs } = await import('../src/engine/client.ts');
const svc = serviceClient();
const orgId='4b383af8-7d9d-4856-93c1-b3c4ed8f63fe', engId='b7b78634-5c6e-49e2-a702-d42d03ca08eb', runId='442a3a82-7293-4dcf-93aa-1e52dd9be8f3', flow='21', target='10.88.12.226/32';
const act=(action:string,decision:string,subject:string,meta:any={})=>svc.from('audit_events').insert({org_id:orgId,engagement_id:engId,actor:'engine',action,decision,subject:String(subject).slice(0,300),meta:{...meta,run_id:runId}});

// Deliver the FIXED approval (grant ALL) through the real resumeRun path.
await svc.from('runs').update({status:'awaiting_approval'}).eq('id',runId);
await resumeRun(runId, true, 'ALL');
console.log('[drive] delivered APPROVED ALL to flow 21 via fixed resumeRun');

let seen=(await getFlowLogs(flow).catch(()=>[])).length; // start from current tail
const deadline=Date.now()+ 12*60_000;
let lastStatus='', approvals=0;
while(Date.now()<deadline){
  await new Promise(r=>setTimeout(r,15000));
  let f:any, logs:any[]=[];
  try{ f=await getFlow(flow); logs=await getFlowLogs(flow);}catch(e:any){console.log('[poll] err',e.message);continue;}
  if(f.status!==lastStatus){console.log(`[poll] flow status=${f.status} logs=${logs.length}`);lastStatus=f.status;}
  let discl=false, gate=false;
  for(const line of logs.slice(seen)){
    await act(`engine.${line.type}`,'allowed',line.text,{flow_id:flow});
    if(line.type==='report'||line.type==='done') discl=true;
    if(line.type==='ask'){ gate=true; }
  }
  seen=logs.length;
  if(gate){
    approvals++;
    console.log(`[drive] agent asked again -> auto-approving ALL (#${approvals})`);
    await svc.from('runs').update({status:'awaiting_approval'}).eq('id',runId);
    await resumeRun(runId, true, 'ALL');
  }
  if(discl){
    const added=await syncFindings({flowId:flow,orgId,engagementId:engId,runId,targetHint:target}).catch(()=>0);
    if(added>0) console.log(`[drive] +${added} new finding(s) surfaced`);
  }
  if(['finished','failed','stopped'].includes(String(f.status).toLowerCase())){console.log('[drive] flow reached terminal:',f.status);break;}
}
const {count}=await svc.from('findings').select('id',{count:'exact',head:true}).eq('run_id',runId);
console.log(`[drive] DONE. approvals-sent=${approvals} findings_total=${count}`);
