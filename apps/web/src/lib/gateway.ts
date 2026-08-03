import { supabase } from './supabase.ts';

const GATEWAY = (import.meta.env.VITE_GATEWAY_URL as string) || 'http://localhost:8787';

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = {
    // Only advertise a JSON body when there actually is one. Sending this header on a
    // bodyless GET/DELETE makes Fastify reject the empty body with 400 (FST_ERR_CTP_EMPTY_JSON_BODY).
    ...(init.body != null ? { 'content-type': 'application/json' } : {}),
    ...(await authHeaders()),
    ...(init.headers as Record<string, string> | undefined),
  };
  const resp = await fetch(`${GATEWAY}${path}`, { ...init, headers });
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `HTTP ${resp.status}`);
  }
  return (await resp.json()) as T;
}

export const gateway = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
