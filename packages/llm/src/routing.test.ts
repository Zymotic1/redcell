import { describe, expect, it } from 'vitest';
import {
  buildRoutePool,
  enabledProviderIds,
  isProviderEnabled,
  balancedIndex,
  routingStrategyOf,
} from './routing.ts';
import type { LlmSettings } from './types.ts';

const base: LlmSettings = {
  provider: 'anthropic',
  model: 'claude-opus-4-8',
  embeddingModel: null,
  mode: 'public',
  baseUrl: null,
};

describe('enabled providers (the absolute toggle gate)', () => {
  it('undefined allowlist → every provider enabled', () => {
    expect(enabledProviderIds(base)).toEqual(['anthropic', 'openai', 'ollama', 'lmstudio']);
    expect(isProviderEnabled(base, 'openai')).toBe(true);
  });
  it('a provider not in the allowlist is never enabled', () => {
    const s: LlmSettings = { ...base, enabledProviders: ['anthropic'] };
    expect(isProviderEnabled(s, 'openai')).toBe(false);
    expect(isProviderEnabled(s, 'anthropic')).toBe(true);
  });
});

describe('buildRoutePool', () => {
  it('leads with the active provider + its chosen model', () => {
    const s: LlmSettings = { ...base, enabledProviders: ['anthropic', 'openai'] };
    const pool = buildRoutePool(s);
    expect(pool[0]).toMatchObject({ provider: 'anthropic', model: 'claude-opus-4-8', isBackup: false });
    // openai follows with its registry default (no explicit config).
    expect(pool.some((t) => t.provider === 'openai')).toBe(true);
  });
  it('adds a backup model for a provider when configured', () => {
    const s: LlmSettings = {
      ...base,
      enabledProviders: ['anthropic'],
      providerModels: { anthropic: { primaryModel: 'claude-opus-4-8', backupModel: 'claude-haiku-4-5' } },
    };
    const pool = buildRoutePool(s);
    expect(pool.map((t) => `${t.model}:${t.isBackup}`)).toEqual([
      'claude-opus-4-8:false',
      'claude-haiku-4-5:true',
    ]);
  });
  it('a disabled provider never appears in the pool', () => {
    const s: LlmSettings = { ...base, enabledProviders: ['anthropic'] };
    expect(buildRoutePool(s).every((t) => t.provider === 'anthropic')).toBe(true);
  });
  it('falls back to a natural order when the active provider is disabled', () => {
    const s: LlmSettings = { ...base, provider: 'anthropic', enabledProviders: ['openai', 'ollama'] };
    const pool = buildRoutePool(s);
    expect(pool[0]!.provider).toBe('openai');
    expect(pool.some((t) => t.provider === 'anthropic')).toBe(false);
  });
});

describe('load-balancing helpers', () => {
  it('round-robin index wraps over the pool size', () => {
    expect([0, 1, 2, 3, 4].map((i) => balancedIndex(i, 3))).toEqual([0, 1, 2, 0, 1]);
    expect(balancedIndex(0, 0)).toBe(0);
  });
  it('routing strategy defaults to failover', () => {
    expect(routingStrategyOf(base)).toBe('failover');
    expect(routingStrategyOf({ ...base, routingStrategy: 'balanced' })).toBe('balanced');
  });
});
