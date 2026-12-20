import { describe, expect, it } from 'vitest';
import { AI_PRESETS, canRunLive, ConfigError, type Env, isDemo, readConfig } from '../src/worker/env';

// Placeholder values only: no real keys are ever used in tests.
const OR_KEY = 'test-openrouter-key';
const FW_KEY = 'test-fireworks-key';
const SC_KEY = 'test-scrapecreators-key';

/** Bindings (D1, Workflows) are irrelevant to config parsing. */
const cfg = (vars: Partial<Env>) => readConfig(vars as Env);

describe('readConfig: provider selection', () => {
  it('defaults to OpenRouter with its own key and preset', () => {
    const c = cfg({ OPENROUTER_API_KEY: OR_KEY, FIREWORKS_API_KEY: FW_KEY });
    expect(c.aiProvider).toBe('openrouter');
    expect(c.aiKey).toBe(OR_KEY);
    expect(c.aiBaseUrl).toBe(AI_PRESETS.openrouter.baseUrl);
    expect(c.model).toBe(AI_PRESETS.openrouter.model);
    expect(c.configError).toBeUndefined();
  });

  it('selects Fireworks case-insensitively and only sends the Fireworks key', () => {
    const c = cfg({ AI_PROVIDER: '  FireWorks ', OPENROUTER_API_KEY: OR_KEY, FIREWORKS_API_KEY: FW_KEY, FIREWORKS_MODEL: 'accounts/x/models/y' });
    expect(c.aiProvider).toBe('fireworks');
    expect(c.aiKey).toBe(FW_KEY);
    expect(c.aiBaseUrl).toBe(AI_PRESETS.fireworks.baseUrl);
    expect(c.model).toBe('accounts/x/models/y');
    expect(cfg({ AI_PROVIDER: 'fireworks', OPENROUTER_API_KEY: OR_KEY }).hasAiKey).toBe(false);
  });

  it('lets the provider-agnostic AI_API_KEY / AI_MODEL override the preset', () => {
    const c = cfg({ AI_PROVIDER: 'fireworks', AI_API_KEY: 'test-generic', FIREWORKS_API_KEY: FW_KEY, AI_MODEL: 'm1' });
    expect(c.aiKey).toBe('test-generic');
    expect(c.model).toBe('m1');
  });

  it('reports an unknown provider as a config error and resolves no key, URL or model', () => {
    const c = cfg({ AI_PROVIDER: 'anthropic', OPENROUTER_API_KEY: OR_KEY, FIREWORKS_API_KEY: FW_KEY, AI_API_KEY: 'test-generic', SCRAPECREATORS_API_KEY: SC_KEY });
    expect(c.configError).toMatch(/AI_PROVIDER "anthropic" is not recognised/);
    expect(c.aiKey).toBeUndefined();
    expect(c.aiBaseUrl).toBe('');
    expect(c.model).toBe('');
    expect(canRunLive(c)).toBe(false);
    expect(() => isDemo(c)).toThrow(ConfigError);
    // Demo mode never needs the AI config, so it still works.
    expect(isDemo(c, true)).toBe(true);
    expect(isDemo(cfg({ AI_PROVIDER: 'anthropic', DEMO_MODE: 'TRUE' }))).toBe(true);
  });
});

describe('readConfig: custom provider', () => {
  it('needs a base URL and a model', () => {
    expect(cfg({ AI_PROVIDER: 'custom', AI_API_KEY: 'test-generic' }).configError).toMatch(/AI_BASE_URL and AI_MODEL/);
    expect(cfg({ AI_PROVIDER: 'custom', AI_BASE_URL: 'https://llm.example.com/v1', AI_API_KEY: 'test-generic' }).configError).toMatch(/AI_BASE_URL and AI_MODEL/);
    expect(cfg({ AI_PROVIDER: 'custom', AI_MODEL: 'my-model', AI_API_KEY: 'test-generic' }).configError).toMatch(/AI_BASE_URL and AI_MODEL/);
  });

  it('never receives a preset provider key', () => {
    const c = cfg({ AI_PROVIDER: 'custom', AI_BASE_URL: 'https://llm.example.com/v1/', AI_MODEL: 'my-model', OPENROUTER_API_KEY: OR_KEY, FIREWORKS_API_KEY: FW_KEY });
    expect(c.configError).toBeUndefined();
    expect(c.aiKey).toBeUndefined();
    expect(c.hasAiKey).toBe(false);
    expect(c.aiBaseUrl).toBe('https://llm.example.com/v1');
  });

  it('uses AI_API_KEY and can run live with a ScrapeCreators key', () => {
    const c = cfg({ AI_PROVIDER: 'custom', AI_BASE_URL: 'https://llm.example.com/v1', AI_MODEL: 'my-model', AI_API_KEY: 'test-generic', SCRAPECREATORS_API_KEY: SC_KEY });
    expect(c.aiKey).toBe('test-generic');
    expect(canRunLive(c)).toBe(true);
    expect(isDemo(c)).toBe(false);
  });

  it('rejects a non-http base URL', () => {
    expect(cfg({ AI_PROVIDER: 'custom', AI_BASE_URL: 'ftp://llm.example.com', AI_MODEL: 'm', AI_API_KEY: 'k' }).configError).toMatch(/http\(s\) URL/);
  });
});

describe('readConfig: tuning values', () => {
  it('falls back to demo when the ScrapeCreators key is missing, without throwing', () => {
    const c = cfg({ OPENROUTER_API_KEY: OR_KEY });
    expect(canRunLive(c)).toBe(false);
    expect(isDemo(c)).toBe(true);
    expect(isDemo(cfg({ OPENROUTER_API_KEY: OR_KEY, SCRAPECREATORS_API_KEY: SC_KEY }))).toBe(false);
  });

  it('parses fallback models, provider sort and clamps numeric settings', () => {
    const c = cfg({
      AI_MODEL: 'primary',
      AI_FALLBACK_MODELS: ' a , primary,, b ',
      AI_PROVIDER_SORT: 'Latency',
      AI_CONCURRENCY: '99',
      CACHE_TTL_HOURS: '-5',
      LIVE_DAILY_CREDIT_LIMIT: '12.7',
    });
    expect(c.fallbackModels).toEqual(['a', 'b']);
    expect(c.providerSort).toBe('latency');
    expect(c.concurrency).toBe(16);
    expect(c.cacheTtlHours).toBe(24);
    expect(c.liveDailyRunLimit).toBe(12);
    expect(cfg({ AI_PROVIDER_SORT: 'cheapest' }).providerSort).toBe('');
  });
});
