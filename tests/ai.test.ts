import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiJson, summarizeBrand, synthesizePlaybook } from '../src/worker/core/ai';
import { playbookSynthesisSchema } from '../src/shared/schemas';
import type { RuntimeConfig } from '../src/worker/env';
import type { AdWithAnalysis } from '../src/shared/types';

const cfg = {
  aiProvider: 'openrouter',
  aiLabel: 'OpenRouter',
  aiKey: 'test-key',
  aiBaseUrl: 'https://openrouter.test/api/v1',
  model: 'deepseek/test-model',
  fallbackModels: [],
  providerSort: '',
  concurrency: 8,
  cacheTtlHours: 24,
} as unknown as RuntimeConfig;

const reply = (message: Record<string, unknown>, finish_reason = 'stop') =>
  new Response(JSON.stringify({ model: 'deepseek/test-model', choices: [{ message, finish_reason }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const okJson = JSON.stringify({ headline: 'The bets behind 3 ads', summary: 'A read.', top_hooks: [], offers: [], plays: [] });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('aiJson recovery', () => {
  it('retries with more tokens and no prose turn when the model only returned reasoning', async () => {
    const calls: { max_tokens: number; messages: { role: string; content: string }[] }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push(JSON.parse(String(init?.body)));
        return calls.length === 1
          ? reply({ content: '', reasoning_content: 'We need our reply to be valid JSON, so first...' }, 'length')
          : reply({ content: okJson });
      }),
    );
    const res = await aiJson(cfg, 'k', { system: 's', user: 'u', schema: playbookSynthesisSchema, label: 'playbook', maxTokens: 900 });
    expect(res.data.headline).toBe('The bets behind 3 ads');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.max_tokens).toBe(900);
    expect(calls[1]!.max_tokens).toBe(1800);
    // The reasoning prose is never replayed as an assistant turn; the repair asks for JSON only.
    expect(calls[1]!.messages.some((m) => m.role === 'assistant')).toBe(false);
    expect(calls[1]!.messages.at(-1)!.content).toMatch(/ONLY one valid JSON object/);
  });

  it('doubles the token budget when the first reply was truncated JSON', async () => {
    const calls: { max_tokens: number; messages: { role: string; content: string }[] }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push(JSON.parse(String(init?.body)));
        return calls.length === 1 ? reply({ content: '{"headline": "The bets", "summary": "Cut off' }, 'length') : reply({ content: okJson });
      }),
    );
    const res = await aiJson(cfg, 'k', { system: 's', user: 'u', schema: playbookSynthesisSchema, label: 'playbook', maxTokens: 900 });
    expect(res.data.headline).toBe('The bets behind 3 ads');
    expect(calls[1]!.max_tokens).toBe(1800);
    expect(calls[1]!.messages.some((m) => m.role === 'assistant')).toBe(true);
  });

  it('synthesizePlaybook requests enough output tokens for the whole playbook', async () => {
    let maxTokens = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        maxTokens = JSON.parse(String(init?.body)).max_tokens;
        return reply({ content: okJson });
      }),
    );
    const ads = [{ id: 'meta:1', platform: 'meta', copy: 'Try it free', analysis: { hook: 'Try it free' } }] as unknown as AdWithAnalysis[];
    await synthesizePlaybook(cfg, 'k', 'Cerebras', ads);
    expect(maxTokens).toBe(1800);
  });
});

describe('summarizeBrand', () => {
  it('accepts a summary nested under brand_summary', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ content: JSON.stringify({ brand_summary: { product: 'P', target_buyer: 'T', value_prop: 'V' } }) })));
    const res = await summarizeBrand(cfg, 'k', 'acme.com', 'Acme sells widgets.');
    expect(res.summary).toEqual({ product: 'P', target_buyer: 'T', value_prop: 'V' });
  });
  it('accepts a flat summary', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ content: JSON.stringify({ product: 'P', target_buyer: 'T', value_prop: 'V' }) })));
    const res = await summarizeBrand(cfg, 'k', 'acme.com', 'Acme sells widgets.');
    expect(res.summary).toEqual({ product: 'P', target_buyer: 'T', value_prop: 'V' });
  });
});
