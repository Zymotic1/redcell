/**
 * Secret resolver abstraction. Keys never live in the DB or in browser code — the
 * server resolves them at call time. Env-backed for dev/self-host; swap for a real
 * secret manager (Vault/KMS) in production without touching callers.
 */
export interface SecretResolver {
  get(name: string): string | undefined;
  has(name: string): boolean;
}

export function envSecretResolver(env: Record<string, string | undefined> = {}): SecretResolver {
  return {
    get: (name) => env[name],
    has: (name) => typeof env[name] === 'string' && env[name] !== '',
  };
}
