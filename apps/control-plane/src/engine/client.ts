/**
 * EngineClient — the ONLY bridge from the control plane to the reused PentAGI engine.
 * PentAGI runs the multi-agent flow (its agents, its Docker smart-containers, its LLM
 * router). We drive it via GraphQL, passing the compiled ComplianceProfile ∩ Scope ∩
 * RoE instruction as the flow mission (the reuse-map "compile boundary"). Auth is a
 * Bearer API token. Self-signed TLS is accepted only when ENGINE_TLS_INSECURE=true
 * (self-hosted dev).
 */
import https from 'node:https';
import http from 'node:http';

function endpoint(): { url: string; token: string } | null {
  const url = process.env.ENGINE_GRAPHQL_URL;
  const token = process.env.ENGINE_API_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

export function engineConfigured(): boolean {
  return endpoint() != null;
}

function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const ep = endpoint();
  if (!ep) return Promise.reject(new Error('engine not configured (ENGINE_GRAPHQL_URL / ENGINE_API_TOKEN)'));
  const u = new URL(ep.url);
  const body = JSON.stringify({ query, variables });
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise<T>((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          authorization: `Bearer ${ep.token}`,
        },
        rejectUnauthorized: process.env.ENGINE_TLS_INSECURE !== 'true',
        // createFlow blocks while PentAGI provisions its container + plans — allow for it.
        timeout: 240_000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(data) as { data?: T; errors?: unknown };
            if (j.errors) reject(new Error(`engine graphql: ${JSON.stringify(j.errors)}`));
            else resolve(j.data as T);
          } catch (e) {
            reject(new Error(`engine parse: ${(e as Error).message}: ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('engine request timeout')));
    req.write(body);
    req.end();
  });
}

export interface EngineFlow {
  id: string;
  title: string;
  status: string;
}

/** Map a tenant LLM provider → a PentAGI modelProvider string. */
export function toModelProvider(provider: string): string {
  if (provider === 'ollama') return 'ollama';
  // LM Studio speaks the OpenAI-compatible surface; the engine reaches it via its
  // Ollama/OpenAI-compatible path (LLM_SERVER_URL / OLLAMA_SERVER_URL). See engine
  // custom provider wiring in apps/engine (pkg/providers/custom).
  if (provider === 'lmstudio') return 'ollama';
  if (provider === 'openai') return 'openai';
  return 'anthropic';
}

/** Dispatch a governed flow: PentAGI plans + runs it under the compiled mission. */
export async function createFlow(modelProvider: string, input: string): Promise<EngineFlow> {
  const d = await gql<{ createFlow: EngineFlow }>(
    'mutation($p:String!,$i:String!){ createFlow(modelProvider:$p, input:$i){ id title status } }',
    { p: modelProvider, i: input },
  );
  return d.createFlow;
}

export async function getFlow(flowId: string): Promise<EngineFlow> {
  const d = await gql<{ flow: EngineFlow }>(
    'query($id:ID!){ flow(flowId:$id){ id title status } }',
    { id: flowId },
  );
  return d.flow;
}

export interface EngineLogLine {
  type: string;
  text: string;
}

/** Pull recent terminal + message logs for a flow → run activity + findings source. */
export async function getFlowLogs(flowId: string): Promise<EngineLogLine[]> {
  const d = await gql<{
    terminalLogs?: Array<{ text?: string; command?: string }>;
    messageLogs?: Array<{ message?: string; type?: string; result?: string }>;
  }>(
    `query($id:ID!){
       terminalLogs(flowId:$id){ text }
       messageLogs(flowId:$id){ type message result }
     }`,
    { id: flowId },
  );
  const out: EngineLogLine[] = [];
  for (const t of d.terminalLogs ?? []) if (t.text) out.push({ type: 'terminal', text: t.text });
  for (const m of d.messageLogs ?? [])
    if (m.message || m.result) out.push({ type: m.type ?? 'message', text: m.message || m.result || '' });
  return out;
}

export interface EngineSubtask {
  title: string;
  status: string;
  description: string;
  result: string;
}
export interface EngineTask {
  id: string;
  title: string;
  status: string;
  result: string;
  subtasks: EngineSubtask[];
}

/**
 * Pull the flow's structured task tree. Each finished subtask carries a markdown
 * `result` (the agent's per-objective report) — the richest source for mapping
 * discovered/exploited vulnerabilities into tenant findings.
 */
export async function getFlowTasks(flowId: string): Promise<EngineTask[]> {
  const d = await gql<{ tasks?: EngineTask[] }>(
    `query($id:ID!){
       tasks(flowId:$id){ id title status result subtasks{ title status description result } }
     }`,
    { id: flowId },
  );
  return d.tasks ?? [];
}

/** Pull only the agent's structured "report"-type message logs (final write-ups). */
export async function getFlowReports(flowId: string): Promise<string[]> {
  const d = await gql<{ messageLogs?: Array<{ type?: string; result?: string; message?: string }> }>(
    `query($id:ID!){ messageLogs(flowId:$id){ type result message } }`,
    { id: flowId },
  );
  return (d.messageLogs ?? [])
    .filter((m) => m.type === 'report')
    .map((m) => m.result || m.message || '')
    .filter(Boolean);
}

export async function stopFlow(flowId: string): Promise<void> {
  await gql('mutation($id:ID!){ stopFlow(flowId:$id) }', { id: flowId }).catch(() => {});
}

/** Send operator input into a running flow — the human driving/interacting with it. */
export async function putUserInput(flowId: string, input: string): Promise<void> {
  await gql('mutation($id:ID!,$i:String!){ putUserInput(flowId:$id, input:$i) }', {
    id: flowId,
    i: input,
  });
}
