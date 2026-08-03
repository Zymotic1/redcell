import { describe, expect, it } from 'vitest';
import { resolveDeployment } from './index.ts';

const base = { SUPABASE_URL: 'http://x:8000', SUPABASE_ANON_KEY: 'k' };

describe('resolveDeployment', () => {
  it('defaults to saas with marketing + signup on', () => {
    const c = resolveDeployment(base);
    expect(c.mode).toBe('saas');
    expect(c.features.marketingLanding).toBe(true);
    expect(c.features.publicSignup).toBe(true);
    expect(c.features.billing).toBe(true);
  });

  it('self-hosted turns off marketing/signup/billing by default', () => {
    const c = resolveDeployment({ ...base, DEPLOYMENT_MODE: 'self-hosted' });
    expect(c.mode).toBe('self-hosted');
    expect(c.features.marketingLanding).toBe(false);
    expect(c.features.publicSignup).toBe(false);
    expect(c.features.billing).toBe(false);
  });

  it('self-hosted can still opt into public signup explicitly', () => {
    const c = resolveDeployment({
      ...base,
      DEPLOYMENT_MODE: 'self-hosted',
      PUBLIC_SIGNUP: 'true',
    });
    expect(c.features.publicSignup).toBe(true);
  });

  it('reads Vite-prefixed env too', () => {
    const c = resolveDeployment({
      VITE_SUPABASE_URL: 'http://y:8000',
      VITE_SUPABASE_ANON_KEY: 'k2',
      VITE_DEPLOYMENT_MODE: 'self-hosted',
    });
    expect(c.mode).toBe('self-hosted');
    expect(c.supabaseUrl).toBe('http://y:8000');
  });

  it('throws when supabase config is missing', () => {
    expect(() => resolveDeployment({})).toThrow(/Missing SUPABASE/);
  });
});
