/**
 * Minimal MCP (Model Context Protocol) client for the control plane — speaks JSON-RPC 2.0 over
 * Streamable HTTP (POST + optional SSE responses) to an MCP tool server (e.g. Playwright-MCP,
 * ZAP-MCP). RedCell uses this to orchestrate best-in-breed TESTED TOOLS for the browser/proxy work
 * PentAGI cannot perform natively (the operator-approved exception to "PentAGI is the only
 * executor"). Dependency-free (Node global fetch); mirrors the engine-side Go client's protocol.
 */

interface RpcResult {
  id?: number;
  result?: unknown;
  error?: { code: number; message: string };
}

export class McpClient {
  private sessionId: string | null = null;
  private nextId = 0;

  constructor(
    private readonly url: string,
    private readonly headers: Record<string, string> = {},
    private readonly timeoutMs = 120_000,
  ) {}

  private async rpc(method: string, params?: unknown, notification = false): Promise<unknown> {
    this.nextId += 1;
    const id = this.nextId;
    const body: Record<string, unknown> = { jsonrpc: '2.0', method };
    if (!notification) body.id = id;
    if (params !== undefined) body.params = params;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
          ...this.headers,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (notification) return null;
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

    const ct = res.headers.get('content-type') ?? '';
    const text = await res.text();
    let payload: RpcResult | undefined;
    if (ct.includes('text/event-stream')) {
      // SSE: pick the event whose data is the JSON-RPC response for our id (or an error).
      for (const block of text.split(/\n\n+/)) {
        const data = block
          .split(/\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('');
        if (!data) continue;
        try {
          const j = JSON.parse(data) as RpcResult;
          if (j.id === id || j.error) {
            payload = j;
            break;
          }
        } catch {
          /* not a JSON-RPC event; skip */
        }
      }
    } else {
      payload = JSON.parse(text) as RpcResult;
    }
    if (!payload) throw new Error(`MCP: no response for ${method}`);
    if (payload.error) throw new Error(`MCP rpc error ${payload.error.code}: ${payload.error.message}`);
    return payload.result;
  }

  /** MCP initialize handshake (required before any tools call). */
  async init(): Promise<void> {
    await this.rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'redcell', version: '1' },
    });
    await this.rpc('notifications/initialized', {}, true).catch(() => {});
  }

  /** List the server's tools ({name, description, inputSchema}). */
  async listTools(): Promise<Array<{ name: string; description?: string }>> {
    const r = (await this.rpc('tools/list', {})) as { tools?: Array<{ name: string; description?: string }> };
    return r.tools ?? [];
  }

  /** Call a tool; returns its concatenated text content. */
  async call(name: string, args: Record<string, unknown> = {}): Promise<string> {
    const r = (await this.rpc('tools/call', { name, arguments: args })) as {
      content?: Array<{ type?: string; text?: string }>;
      isError?: boolean;
    };
    const txt = (r.content ?? [])
      .map((c) => c.text ?? '')
      .filter(Boolean)
      .join('\n');
    return r.isError ? `tool error:\n${txt}` : txt;
  }
}
