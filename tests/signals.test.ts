import { describe, expect, it } from 'vitest';
import { competitorSignals } from '../src/shared/format';
import type { AdWithAnalysis, CompareBrand } from '../src/shared/types';

const ad = (o: Partial<AdWithAnalysis> & { id: string }): AdWithAnalysis =>
  ({
    status: 'active',
    platform: 'meta',
    media_type: 'image',
    format_detail: null,
    headline: null,
    copy: 'Try it today.',
    cta: null,
    landing_url: null,
    ad_library_url: null,
    days_running: 40,
    analysis: null,
    ...o,
  }) as unknown as AdWithAnalysis;

const brand = (name: string, domain: string, ads: AdWithAnalysis[], platforms: Record<string, number>): CompareBrand =>
  ({
    brand: { id: domain, query: domain, domain, display_name: name, initials: name.slice(0, 2).toUpperCase() },
    teardown: {
      ads,
      platforms: ['meta', 'google', 'tiktok', 'linkedin'].map((platform) => ({ platform, ads: platforms[platform] ?? 0, status: 'ok', latency_ms: 0 })),
      playbook: { top_hooks: [], offers: [], formats: [] },
    },
  }) as unknown as CompareBrand;

describe('competitorSignals', () => {
  it('splits long-running ads into built-to-sell and likely brand building', () => {
    const sell = ad({ id: 'm:1', days_running: 120, cta: 'Shop now', analysis: { hook: 'Save time', angle: 'Speed', offer: '20% off', cta: 'Shop now' } as never });
    const brandAd = ad({ id: 'm:2', days_running: 90, cta: 'Learn more', analysis: { hook: 'Our story', angle: 'Founder story', offer: 'No explicit offer', cta: 'Learn more' } as never });
    const short = ad({ id: 'm:3', days_running: 10, cta: 'Buy now', analysis: { hook: 'New', angle: 'Launch', offer: 'Free trial', cta: 'Buy now' } as never });
    const hidden = ad({ id: 'm:4', days_running: null, cta: 'Shop now' });
    const stopped = ad({ id: 'm:5', status: 'stopped', days_running: 300, cta: 'Shop now' });
    const s = competitorSignals([brand('Acme', 'acme.com', [sell, brandAd, short, hidden, stopped], { meta: 5, google: 2 })]);
    expect(s.selling.map((c) => c.ad.id)).toEqual(['m:1']);
    expect(s.brand.map((c) => c.ad.id)).toEqual(['m:2']);
    expect(s.platformPresence.find((p) => p.platform === 'meta')).toEqual({ platform: 'meta', withAds: 1, total: 1 });
    expect(s.platformPresence.find((p) => p.platform === 'tiktok')).toEqual({ platform: 'tiktok', withAds: 0, total: 1 });
  });

  it('flags a competitor doubling down on one hook with 3+ live ads', () => {
    const hook = { hook: 'Try it free', angle: 'Risk reversal', offer: 'Free trial', cta: 'Start free' } as never;
    const ads = [
      ad({ id: 'm:a', days_running: 100, analysis: hook }),
      ad({ id: 'm:b', days_running: 80, analysis: hook }),
      ad({ id: 'm:c', days_running: 60, analysis: hook }),
      ad({ id: 'm:d', days_running: 50, analysis: { hook: 'Other', angle: 'Other', offer: '', cta: '' } as never }),
    ];
    const s = competitorSignals([brand('Acme', 'acme.com', ads, { meta: 4 })]);
    expect(s.doublingDown).toHaveLength(1);
    expect(s.doublingDown[0]!.variants).toBe(3);
    expect(s.doublingDown[0]!.ad.id).toBe('m:a');
  });

  it('skips unanalyzed ads for intent labels and ignores advertiser-name headlines for doubling down', () => {
    const noAnalysis = ad({ id: 'm:x', days_running: 200, cta: '50% off', analysis: null });
    const namedHeadline = [1, 2, 3].map((n) => ad({ id: `m:h${n}`, days_running: 90 + n, headline: 'Acme', analysis: null }));
    const nameHooks = [1, 2, 3].map((n) => ad({ id: `m:n${n}`, days_running: 80 + n, analysis: { hook: 'Acme', angle: 'A', offer: '', cta: '' } as never }));
    const s = competitorSignals([brand('Acme', 'acme.com', [noAnalysis, ...namedHeadline, ...nameHooks], { meta: 7 })]);
    expect(s.selling).toEqual([]);
    expect(s.doublingDown).toEqual([]);
  });

  it('normalizes CTA separators and counts only platforms that were actually queried', () => {
    const shop = ad({ id: 'm:s', days_running: 60, cta: 'SHOP_NOW', analysis: { hook: 'Buy', angle: 'A', offer: 'No explicit offer', cta: 'SHOP_NOW' } as never });
    const b = brand('Acme', 'acme.com', [shop], { meta: 2, google: 0 });
    b.teardown.platforms = [
      { platform: 'meta', status: 'ok', ads: 2, latency_ms: 0 },
      { platform: 'google', status: 'error', ads: 0, latency_ms: 0 },
      { platform: 'tiktok', status: 'empty', ads: 0, latency_ms: 0 },
    ] as never;
    const s = competitorSignals([b]);
    expect(s.selling.map((c) => c.ad.id)).toEqual(['m:s']);
    expect(s.platformPresence.find((p) => p.platform === 'meta')).toEqual({ platform: 'meta', withAds: 1, total: 1 });
    expect(s.platformPresence.find((p) => p.platform === 'google')).toEqual({ platform: 'google', withAds: 0, total: 0 });
    expect(s.platformPresence.find((p) => p.platform === 'tiktok')).toEqual({ platform: 'tiktok', withAds: 0, total: 1 });
  });

  it('caps each group at 3 and keeps one card per competitor, longest first', () => {
    const comps = [1, 2, 3, 4].map((n) =>
      brand(`B${n}`, `b${n}.com`, [ad({ id: `m:${n}`, days_running: n * 10 + 30, cta: 'Shop now', analysis: { hook: `H${n}`, angle: 'A', offer: '10% off', cta: 'Shop now' } as never })], { meta: 1 }),
    );
    const s = competitorSignals(comps);
    expect(s.selling).toHaveLength(3);
    expect(s.selling.map((c) => c.ad.days_running)).toEqual([70, 60, 50]);
  });
});
