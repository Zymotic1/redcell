/**
 * Browser reconnaissance of a web application via Playwright-MCP — the browser-native mapping
 * PentAGI won't do natively (it defaults to CLI, which cannot render a single-page app). RedCell
 * orchestrates Playwright (a TESTED TOOL, in the sandbox) to load the SPA, render its client-side
 * JS, walk its routes, and capture the REAL request surface (the /api|/rest|/graphql endpoints the
 * app calls) — the surface curl/nc miss entirely. The result seeds PentAGI's actual vuln testing.
 *
 * Read-only mapping (navigate/snapshot/observe); no exploitation here. Scope is enforced by the
 * caller (in-scope target) + the sandbox egress cage. This is the operator-approved use of a tested
 * tool for a function PentAGI cannot perform natively.
 */
import { McpClient } from '../engine/mcp-client.ts';

export interface SpaForm {
  action: string | null;
  method: string;
  inputs: string[];
}

export interface SpaSurface {
  baseUrl: string;
  title: string;
  routes: string[]; // discovered client-side routes / same-origin links
  apiEndpoints: string[]; // /api|/rest|/graphql|XHR endpoints observed in the network log
  forms: SpaForm[];
  requestCount: number;
  snapshotExcerpt: string;
  error?: string;
}

const API_RE = /\/(api|rest|graphql|v\d+)\//i;

function playwrightUrl(): string {
  return process.env.PLAYWRIGHT_MCP_URL ?? 'http://127.0.0.1:8790/mcp';
}

/** Extract absolute-ish endpoint paths from a Playwright network_requests text dump. */
function parseEndpoints(networkText: string, host: string): string[] {
  const urls = new Set<string>();
  const re = /https?:\/\/[^\s"'<>)]+/gi;
  for (const m of networkText.matchAll(re)) {
    const u = m[0].replace(/[.,)]+$/, '');
    if (host && !u.includes(host)) continue;
    if (API_RE.test(u) || /\.(json|php|aspx?|do|action)(\?|$)/i.test(u)) urls.add(u);
  }
  return [...urls].slice(0, 200);
}

/**
 * Map a web app's surface with a real browser. clickThrough walks discovered same-origin routes to
 * trigger more of the app's API calls (bounded). Best-effort per step: a tool error degrades the
 * result rather than throwing, so a partial map is still returned.
 */
export async function reconSpa(
  baseUrl: string,
  opts: { mcpUrl?: string; clickThrough?: boolean; maxRoutes?: number } = {},
): Promise<SpaSurface> {
  const surface: SpaSurface = {
    baseUrl,
    title: '',
    routes: [],
    apiEndpoints: [],
    forms: [],
    requestCount: 0,
    snapshotExcerpt: '',
  };
  let host = '';
  try {
    host = new URL(baseUrl).host;
  } catch {
    /* leave host blank */
  }

  const client = new McpClient(opts.mcpUrl ?? playwrightUrl());
  try {
    await client.init();
  } catch (e) {
    surface.error = `mcp init failed: ${(e as Error).message}`;
    return surface;
  }

  const safe = (p: Promise<string>) => p.catch((e) => `__err__:${(e as Error).message}`);

  // browser_network_requests is per-current-page (it resets on navigation), so we snapshot it after
  // EVERY navigation and accumulate. requestCount + apiEndpoints aggregate across all routes walked.
  const endpoints = new Set<string>();
  let totalRequests = 0;
  const collectNetwork = async () => {
    const net = await safe(client.call('browser_network_requests', {}));
    totalRequests += (net.match(/https?:\/\//gi) ?? []).length;
    for (const e of parseEndpoints(net, host)) endpoints.add(e);
  };

  await safe(client.call('browser_navigate', { url: baseUrl }));
  // Give the SPA a moment to bootstrap + fire its initial XHRs.
  await safe(client.call('browser_wait_for', { time: 3 }));
  await collectNetwork();

  const snap = await safe(client.call('browser_snapshot', {}));
  surface.snapshotExcerpt = snap.slice(0, 6000);

  // Pull structured page facts (title, same-origin links, forms) from the rendered DOM.
  const evalFn =
    '() => ({ title: document.title, ' +
    'links: Array.from(document.querySelectorAll("a[href]")).map(a => a.getAttribute("href")).filter(Boolean), ' +
    'forms: Array.from(document.forms).map(f => ({ action: f.getAttribute("action"), method: (f.method||"get"), ' +
    'inputs: Array.from(f.elements).map(e => e.getAttribute("name")).filter(Boolean) })) })';
  const evalOut = await safe(client.call('browser_evaluate', { function: evalFn }));
  try {
    // Playwright-MCP wraps the return value as "### Result\n<json>\n### Ran Playwright code…".
    const resultBlock = /###\s*Result\s*\n([\s\S]*?)(?:\n###|$)/.exec(evalOut)?.[1] ?? evalOut;
    const m = /\{[\s\S]*\}/.exec(resultBlock);
    if (m) {
      const parsed = JSON.parse(m[0]) as { title?: string; links?: string[]; forms?: SpaForm[] };
      surface.title = parsed.title ?? '';
      surface.forms = (parsed.forms ?? []).slice(0, 100);
      const routes = new Set<string>();
      for (const l of parsed.links ?? []) {
        if (!l || l.startsWith('mailto:') || l.startsWith('tel:') || l.startsWith('javascript:')) continue;
        routes.add(l.length > 200 ? l.slice(0, 200) : l);
      }
      surface.routes = [...routes].slice(0, 200);
    }
  } catch {
    /* evaluate returned non-JSON; keep what we have */
  }

  // Optionally exercise the app: walk a bounded set of discovered routes to trigger more API calls.
  if (opts.clickThrough !== false) {
    const cap = opts.maxRoutes ?? 12;
    const toVisit = surface.routes
      .filter((r) => r.startsWith('#') || r.startsWith('/') || r.includes(host))
      .slice(0, cap);
    for (const r of toVisit) {
      const abs = r.startsWith('http') ? r : new URL(r, baseUrl).href;
      if (host && !abs.includes(host)) continue;
      await safe(client.call('browser_navigate', { url: abs }));
      await safe(client.call('browser_wait_for', { time: 1 }));
      await collectNetwork();
    }
  }

  surface.requestCount = totalRequests;
  surface.apiEndpoints = [...endpoints].slice(0, 300);
  return surface;
}
