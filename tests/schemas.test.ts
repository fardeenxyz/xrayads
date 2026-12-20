import { describe, expect, it } from 'vitest';
import {
  adAnalysisSchema,
  brandProfilesSchema,
  briefAiSchema,
  briefInputSchema,
  profileRefSchema,
  teardownInputSchema,
} from '../src/shared/schemas';

const briefAd = (i: number) => ({ id: `meta:${i}`, brand: 'Ridge', platform: 'meta', copy: 'Slim wallet.', hook: 'Built to last', days_running: 30 });

describe('briefInputSchema', () => {
  it('accepts 1 to 30 ads', () => {
    expect(briefInputSchema.safeParse({ ads: [briefAd(1)] }).success).toBe(true);
    expect(briefInputSchema.safeParse({ ads: Array.from({ length: 30 }, (_, i) => briefAd(i)) }).success).toBe(true);
  });

  it('rejects zero, more than 30, or a missing ads list', () => {
    expect(briefInputSchema.safeParse({ ads: [] }).success).toBe(false);
    expect(briefInputSchema.safeParse({ ads: Array.from({ length: 31 }, (_, i) => briefAd(i)) }).success).toBe(false);
    expect(briefInputSchema.safeParse({}).success).toBe(false);
  });

  it('coerces junk fields to safe defaults and caps long text', () => {
    const parsed = briefInputSchema.parse({ ads: [{ id: 42, copy: 'x'.repeat(5000), headline: 7, days_running: 'long' }] });
    const ad = parsed.ads[0]!;
    expect(ad.id).toBe('');
    expect(ad.copy).toHaveLength(2500);
    expect(ad.headline).toBeNull();
    expect(ad.days_running).toBeNull();
    expect(ad.brand).toBe('');
  });
});

describe('profile refs', () => {
  it('trims and accepts a valid ref', () => {
    expect(profileRefSchema.parse({ id: ' 101 ', name: ' Ridge ' })).toEqual({ id: '101', name: 'Ridge' });
  });

  it('rejects empty or oversized ids and names', () => {
    expect(profileRefSchema.safeParse({ id: '   ', name: 'Ridge' }).success).toBe(false);
    expect(profileRefSchema.safeParse({ id: 'x'.repeat(81), name: 'Ridge' }).success).toBe(false);
    expect(profileRefSchema.safeParse({ id: '1', name: 'x'.repeat(121) }).success).toBe(false);
    expect(profileRefSchema.safeParse({ id: '1' }).success).toBe(false);
  });

  it('allows any subset of platforms but validates each ref', () => {
    expect(brandProfilesSchema.safeParse({}).success).toBe(true);
    expect(brandProfilesSchema.safeParse({ meta: { id: '101', name: 'Ridge' }, tiktok: { id: '7000', name: 'RIDGE' } }).success).toBe(true);
    expect(brandProfilesSchema.safeParse({ linkedin: { id: '', name: 'Ridge' } }).success).toBe(false);
  });
});

describe('teardownInputSchema', () => {
  it('accepts a minimal and a full request', () => {
    expect(teardownInputSchema.safeParse({ brand_or_domain: 'ridge.com' }).success).toBe(true);
    expect(
      teardownInputSchema.safeParse({ brand_or_domain: 'Ridge', platforms: ['meta', 'tiktok'], max_ads: 24, country: 'US', profiles: { meta: { id: '101', name: 'Ridge' } } })
        .success,
    ).toBe(true);
  });

  it('rejects out-of-range max_ads, unknown platforms and an empty brand', () => {
    expect(teardownInputSchema.safeParse({ brand_or_domain: 'ridge.com', max_ads: 2 }).success).toBe(false);
    expect(teardownInputSchema.safeParse({ brand_or_domain: 'ridge.com', max_ads: 61 }).success).toBe(false);
    expect(teardownInputSchema.safeParse({ brand_or_domain: 'ridge.com', platforms: ['snapchat'] }).success).toBe(false);
    expect(teardownInputSchema.safeParse({ brand_or_domain: '' }).success).toBe(false);
  });
});

describe('AI output schemas', () => {
  it('adAnalysisSchema cleans hooks and fills defaults instead of failing', () => {
    const a = adAnalysisSchema.parse({ hook: '"Your wallet called."', confidence: 'very high', offer: 12 });
    expect(a.hook).toBe('Your wallet called.');
    expect(a.confidence).toBe('medium');
    expect(a.offer).toBe('No explicit offer');
    expect(a.angle).toBe('Unclear angle');
    expect(adAnalysisSchema.parse({ hook: 'Not stated' }).hook).toBe('');
  });

  it('briefAiSchema rejects an empty brief and accepts one with content', () => {
    expect(briefAiSchema.safeParse({}).success).toBe(false);
    expect(briefAiSchema.safeParse({ headline: '  ' }).success).toBe(false);
    expect(briefAiSchema.safeParse({ tests: [{ hook: 'Try a 3-second unboxing', format: 'Video', why: 'Proven' }] }).success).toBe(true);
  });
});
