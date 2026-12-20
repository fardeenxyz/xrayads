import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  analyzableSample,
  balancedSample,
  cleanHook,
  computePlaybook,
  DAY_MS,
  hasReadableContent,
  hookText,
  isNewAd,
  slugifyBrand,
} from '../src/shared/format';
import { ids, makeAd, makeAnalyzedAd } from './helpers';

describe('cleanHook', () => {
  it('removes wrapping quotes (straight, curly, nested) and collapses whitespace', () => {
    expect(cleanHook('"Your wallet called."')).toBe('Your wallet called.');
    expect(cleanHook('“‘Stop overpaying’”')).toBe('Stop overpaying');
    expect(cleanHook('  Buy   once,\n cry once ')).toBe('Buy once, cry once');
  });

  it('keeps quotes that are part of the hook', () => {
    expect(cleanHook('Say "hi" to Ridge')).toBe('Say "hi" to Ridge');
  });

  it('turns model placeholders into an empty string', () => {
    for (const p of ['Not stated', 'Not stated.', 'N/A', 'none', 'No clear hook', 'No explicit hook stated!', '"Unknown"', '—', '…', '--']) {
      expect(cleanHook(p), p).toBe('');
    }
    expect(cleanHook(null)).toBe('');
    expect(cleanHook(undefined)).toBe('');
  });
});

describe('hookText', () => {
  it('drops a hook that only repeats an advertiser name', () => {
    expect(hookText('Fireworks AI', 'fireworks-ai')).toBe('');
    expect(hookText('"Ridge."', null, 'Ridge')).toBe('');
  });

  it('keeps a real hook and still filters placeholders', () => {
    expect(hookText('Ridge wallets last forever', 'Ridge')).toBe('Ridge wallets last forever');
    expect(hookText('Not stated', 'Ridge')).toBe('');
  });
});

describe('hasReadableContent', () => {
  const base = { copy: '', headline: null, transcript: null, landing_url: null, advertiser: 'Ridge Wallet' };

  it('is true for copy, a transcript, a real headline or a real landing page', () => {
    expect(hasReadableContent({ ...base, copy: 'Slim wallet, lifetime warranty.' })).toBe(true);
    expect(hasReadableContent({ ...base, transcript: '0:00 Hey there' })).toBe(true);
    expect(hasReadableContent({ ...base, headline: 'Built to last' })).toBe(true);
    expect(hasReadableContent({ ...base, landing_url: 'https://ridge.com/wallets' })).toBe(true);
  });

  it('is false when the only text is the advertiser name or an ad-library link', () => {
    expect(hasReadableContent(base)).toBe(false);
    expect(hasReadableContent({ ...base, copy: '   ' })).toBe(false);
    expect(hasReadableContent({ ...base, headline: 'Ridge Wallet' })).toBe(false);
    // TikTok reports the brand name as the headline while the advertiser is the legal entity name.
    expect(hasReadableContent({ ...base, advertiser: 'GYMSHARK LTD', headline: 'Gymshark' })).toBe(false);
    expect(hasReadableContent({ ...base, landing_url: 'https://www.facebook.com/ads/library/?id=1' })).toBe(false);
    expect(hasReadableContent({ ...base, landing_url: 'adstransparency.google.com/advertiser/AR1' })).toBe(false);
  });
});

describe('balancedSample', () => {
  const meta = [100, 90, 80].map((d, i) => makeAd({ id: `m${i + 1}`, platform: 'meta', days_running: d }));
  const google = [50, 40].map((d, i) => makeAd({ id: `g${i + 1}`, platform: 'google', days_running: d }));

  it('round-robins across platforms, the platform with the longest-running ad first', () => {
    expect(ids(balancedSample([...google, ...meta], 4))).toEqual(['m1', 'g1', 'm2', 'g2']);
    // Google runs out: the leftover slot goes to Meta.
    expect(ids(balancedSample([...google, ...meta], 5))).toEqual(['m1', 'g1', 'm2', 'g2', 'm3']);
  });

  it('fills with active ads first and only uses stopped ads for slots left over', () => {
    const old = makeAd({ id: 's1', platform: 'tiktok', status: 'stopped', days_running: 900 });
    expect(ids(balancedSample([old, ...meta, ...google], 3))).toEqual(['m1', 'g1', 'm2']);
    expect(ids(balancedSample([old, meta[0]!], 3))).toEqual(['m1', 's1']);
  });

  it('is deterministic and handles max <= 0', () => {
    const input = [...meta, ...google];
    expect(ids(balancedSample(input, 3))).toEqual(ids(balancedSample(input.slice().reverse(), 3)));
    expect(balancedSample(input, 0)).toEqual([]);
  });

  it('breaks longevity ties by id, whatever the input order', () => {
    const tied = ['c', 'a', 'b'].map((id) => makeAd({ id, platform: 'meta', days_running: 30, started_at: '2026-11-20T00:00:00Z' }));
    expect(ids(balancedSample(tied, 2))).toEqual(['a', 'b']);
    expect(ids(balancedSample(tied.slice().reverse(), 2))).toEqual(['a', 'b']);
  });
});

describe('analyzableSample', () => {
  it('gives readable ads the slots first; unreadable ads only fill what is left', () => {
    const readable = makeAd({ id: 'r1', platform: 'meta', days_running: 5, copy: 'Real copy' });
    const blank1 = makeAd({ id: 'u1', platform: 'google', days_running: 500 });
    const blank2 = makeAd({ id: 'u2', platform: 'google', days_running: 400 });
    expect(ids(analyzableSample([blank1, blank2, readable], 1))).toEqual(['r1']);
    expect(ids(analyzableSample([blank1, blank2, readable], 2))).toEqual(['r1', 'u1']);
  });
});

describe('isNewAd', () => {
  const now = new Date('2026-12-20T12:00:00Z').getTime();
  const daysAgo = (d: number) => new Date(now - d * DAY_MS).toISOString();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the start timestamp: within 14 days is new, older is not', () => {
    expect(isNewAd({ started_at: daysAgo(3), days_running: 999 })).toBe(true);
    expect(isNewAd({ started_at: daysAgo(14), days_running: null })).toBe(true);
    expect(isNewAd({ started_at: daysAgo(14.01), days_running: 0 })).toBe(false);
    expect(isNewAd({ started_at: daysAgo(-1), days_running: null })).toBe(false); // future start date
  });

  it('is status-independent (a paused ad launched last week is still new creative)', () => {
    const stopped = makeAd({ id: 'p', status: 'stopped', started_at: daysAgo(5), ended_at: daysAgo(1), days_running: 4 });
    expect(isNewAd(stopped)).toBe(true);
  });

  it('falls back to days_running when there is no usable start date', () => {
    expect(isNewAd({ started_at: null, days_running: 5 })).toBe(true);
    expect(isNewAd({ started_at: 'not a date', days_running: 5 })).toBe(true);
    expect(isNewAd({ started_at: null, days_running: 20 })).toBe(false);
    expect(isNewAd({ started_at: null, days_running: null })).toBe(false);
  });
});

describe('computePlaybook', () => {
  const a1 = makeAnalyzedAd(
    { id: 'meta:1', platform: 'meta', days_running: 200, media_type: 'video', format_detail: 'Video' },
    { hook: '"Your wallet called."', offer: 'Free shipping.' },
  );
  const a2 = makeAnalyzedAd({ id: 'google:2', platform: 'google', days_running: 50, media_type: 'text' }, { hook: 'Ridge', offer: 'Free shipping' });
  const a3 = makeAnalyzedAd(
    { id: 'tiktok:3', platform: 'tiktok', status: 'stopped', days_running: 400, media_type: 'video' },
    { hook: 'Lifetime warranty', offer: 'No explicit offer' },
  );
  const extra = makeAd({ id: 'meta:4', platform: 'meta', days_running: 300, media_type: 'image' });
  const synth = {
    headline: '',
    summary: 'Ridge sells durability.',
    top_hooks: [
      { hook: 'anything', ad_id: 'meta:1' },
      { hook: 'Ridge', ad_id: 'google:2' },
      { hook: 'Lifetime warranty', ad_id: null },
    ],
    offers: ['Model offer'],
    plays: ['one', '', 'two', 'three', 'four', 'five'],
  };

  it('merges the synthesis with deterministic stats', () => {
    const p = computePlaybook([a1, a2, a3], synth, [a1, a2, a3, extra], 'Ridge');
    expect(p.headline).toBe('What this competitor is betting on');
    expect(p.summary).toBe('Ridge sells durability.');
    // Hooks resolve by ad id or text; a hook that only repeats the brand name is skipped.
    expect(p.top_hooks.map((h) => [h.ad_id, h.hook])).toEqual([
      ['meta:1', 'Your wallet called.'],
      ['tiktok:3', 'Lifetime warranty'],
    ]);
    expect(p.top_hooks[0]).toMatchObject({ days_running: 200, platform: 'meta', format: 'Video' });
    // Offers come from the analyses (placeholders dropped, trailing period normalized), not the model list.
    expect(p.offers).toEqual([{ offer: 'Free shipping', ads: 2 }]);
    // Platform mix covers every fetched ad, not just the analyzed ones.
    expect(p.platform_mix[0]).toEqual({ platform: 'meta', ads: 2, share: 50 });
    expect(p.platform_mix.reduce((n, m) => n + m.ads, 0)).toBe(4);
    // Longest-running counts only live ads (the stopped 400-day ad is excluded).
    expect(p.longest_running_days).toBe(300);
    expect(p.plays).toEqual(['one', 'two', 'three', 'four']);
  });

  it('falls back to the analyzed ads when the model returns no usable hooks, and to model offers when none are computed', () => {
    const brandOnly = makeAnalyzedAd({ id: 'google:8', platform: 'google', days_running: 50 }, { hook: 'Ridge', offer: 'N/A' });
    const noOffer = makeAnalyzedAd({ id: 'meta:9', platform: 'meta', days_running: 10 }, { hook: 'Fresh hook', offer: 'None' });
    const p = computePlaybook([brandOnly, noOffer], { ...synth, top_hooks: [], offers: ['Model offer', ''] }, undefined, 'Ridge');
    expect(p.top_hooks.map((h) => h.ad_id)).toEqual(['meta:9']);
    expect(p.offers).toEqual([{ offer: 'Model offer', ads: 0 }]);
    expect(p.longest_running_days).toBe(50);
  });
});

describe('slugifyBrand', () => {
  it('keeps full hostnames distinct and slugifies bare names', () => {
    expect(slugifyBrand('https://www.Ridge.com/wallets')).toBe('ridge.com');
    expect(slugifyBrand('ridge.co.uk')).not.toBe(slugifyBrand('ridge-co.uk'));
    expect(slugifyBrand('  Ridge Wallet ')).toBe('ridge-wallet');
  });
});
