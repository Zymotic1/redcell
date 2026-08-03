import { describe, expect, it } from 'vitest';
import { PROVIDERS, defaultSettingsFor, validationModel } from './registry.ts';
import { resolveEffectiveLlm } from './resolve.ts';
import { envSecretResolver } from './secrets.ts';
import type { LlmSettings } from './types.ts';

describe('registry', () => {
  it('marks anthropic/openai public and ollama private', () => {
    expect(PROVIDERS.anthropic.kind).toBe('public');
    expect(PROVIDERS.openai.kind).toBe('public');
    expect(PROVIDERS.ollama.kind).toBe('private');
  });
  it('anthropic default is a current model (not the retired 4.0)', () => {
    expect(PROVIDERS.anthropic.defaultModel).toBe('claude-opus-4-8');
  });
  it('defaultSettingsFor derives mode from provider kind', () => {
    expect(defaultSettingsFor('ollama').mode).toBe('private');
    expect(defaultSettingsFor('anthropic').mode).toBe('public');
  });
  it('validation uses a cheap anthropic model', () => {
    expect(validationModel('anthropic', 'claude-opus-4-8')).toBe('claude-haiku-4-5');
    expect(validationModel('openai', 'gpt-5.4')).toBe('gpt-5.4');
  });
});

describe('resolveEffectiveLlm (firm default ∩ engagement override)', () => {
  const firm: LlmSettings = {
    provider: 'anthropic',
    model: 'claude-opus-4-8',
    embeddingModel: null,
    mode: 'public',
    baseUrl: null,
  };
  it('returns firm default when no override', () => {
    expect(resolveEffectiveLlm(firm)).toEqual(firm);
  });
  it('engagement can switch to a private provider (override wins per field)', () => {
    const eff = resolveEffectiveLlm(firm, { provider: 'ollama', model: 'llama3.1', mode: 'private' });
    expect(eff.provider).toBe('ollama');
    expect(eff.mode).toBe('private');
    expect(eff.model).toBe('llama3.1');
  });
  it('partial override inherits unset fields', () => {
    const eff = resolveEffectiveLlm(firm, { model: 'claude-haiku-4-5' });
    expect(eff.provider).toBe('anthropic');
    expect(eff.model).toBe('claude-haiku-4-5');
  });
});

describe('envSecretResolver', () => {
  it('reads presence + value from injected env', () => {
    const r = envSecretResolver({ ANTHROPIC_API_KEY: 'sk-x' });
    expect(r.has('ANTHROPIC_API_KEY')).toBe(true);
    expect(r.get('ANTHROPIC_API_KEY')).toBe('sk-x');
    expect(r.has('MISSING')).toBe(false);
  });
});
