import { describe, expect, it } from 'vitest';
import { coreName, keepBrandAds } from '../src/worker/core/identity';
import { ids, makeAd } from './helpers';

const modal = { domain: 'modal.com', name: 'Modal' };

describe('coreName', () => {
  it('strips trailing legal and generic suffixes', () => {
    expect(coreName('Fireworks AI, Inc.')).toBe('fireworks');
    expect(coreName('Baseten Labs, Inc')).toBe('baseten');
    expect(coreName('GYMSHARK LTD')).toBe('gymshark');
  });

  it('keeps distinguishing words and never strips a name down to nothing', () => {
    expect(coreName('Moda Latina')).toBe('modalatina');
    expect(coreName('MODAL FASHION')).toBe('modalfashion');
    expect(coreName('AI')).toBe('ai');
    expect(coreName(null)).toBe('');
    expect(coreName(undefined)).toBe('');
  });
});

describe('keepBrandAds', () => {
  it('returns an empty, unmatched result for no ads', () => {
    expect(keepBrandAds([], modal)).toEqual({ ads: [], dropped: 0, matchedBy: null });
  });

  it('keeps the whole advertiser group once one ad lands on the brand domain (LinkedIn "Modal" search)', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: '1', platform: 'linkedin', advertiser: 'Modal', advertiser_id: '111', landing_url: 'https://modal.com/blog' }),
        makeAd({ id: '2', platform: 'linkedin', advertiser: 'Modal', advertiser_id: '111', landing_url: null }),
        makeAd({ id: '3', platform: 'linkedin', advertiser: 'MODAL', advertiser_id: '222', landing_url: null }),
        makeAd({ id: '4', platform: 'linkedin', advertiser: 'Modality Solutions', advertiser_id: '333', landing_url: 'https://modality-solutions.com/guide' }),
      ],
      modal,
    );
    expect(ids(r.ads)).toEqual(['1', '2']);
    expect(r.matchedBy).toBe('domain');
    expect(r.dropped).toBe(2);
  });

  it('keeps every advertiser group confirmed by the domain (e.g. a brand with two Meta pages)', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: 'p1', advertiser: 'Modal', advertiser_id: '1', landing_url: 'https://modal.com/a' }),
        makeAd({ id: 'p2', advertiser: 'Modal Careers', advertiser_id: '2', landing_url: 'https://modal.com/careers' }),
        makeAd({ id: 'p3', advertiser: 'Modal Careers', advertiser_id: '2', landing_url: null }),
      ],
      modal,
    );
    expect(ids(r.ads)).toEqual(['p1', 'p2', 'p3']);
    expect(r.dropped).toBe(0);
  });

  it('treats a subdomain landing page as the brand registrable domain', () => {
    const r = keepBrandAds([makeAd({ id: 'a', advertiser: 'Modal Labs', advertiser_id: '9', landing_url: 'https://go.modal.com/gpu?utm=x' })], modal);
    expect(ids(r.ads)).toEqual(['a']);
    expect(r.matchedBy).toBe('domain');
  });

  it('rejects a namesake page (Meta "Modal" → "Moda Latina")', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: 'm1', advertiser: 'Moda Latina', advertiser_id: '9', landing_url: 'https://modalatina.it/x' }),
        makeAd({ id: 'm2', advertiser: 'Moda Latina', advertiser_id: '9', landing_url: null }),
      ],
      modal,
    );
    expect(r.ads).toEqual([]);
    expect(r.dropped).toBe(2);
    expect(r.matchedBy).toBeNull();
  });

  it('accepts the single exact-name group with an advertiser id when no ad proves the domain', () => {
    const r = keepBrandAds([makeAd({ id: 't1', platform: 'tiktok', advertiser: 'GYMSHARK LTD', advertiser_id: '70' })], {
      domain: 'gymshark.com',
      name: 'Gymshark',
    });
    expect(ids(r.ads)).toEqual(['t1']);
    expect(r.matchedBy).toBe('name');
    expect(r.dropped).toBe(0);
  });

  it('does not accept a name that only starts with the brand name', () => {
    const r = keepBrandAds([makeAd({ id: 't2', platform: 'tiktok', advertiser: 'MODAL FASHION', advertiser_id: '71' })], modal);
    expect(r.ads).toEqual([]);
  });

  it('drops an exact-name group whose ads point at another website', () => {
    const r = keepBrandAds([makeAd({ id: 'x', advertiser: 'Modal', advertiser_id: '5', landing_url: 'https://modal.com.au/workshop' })], modal);
    expect(r.ads).toEqual([]);
    expect(r.matchedBy).toBeNull();
  });

  it('treats shorteners, app stores and deep-link redirectors as neutral (not "another website")', () => {
    const fireworks = { domain: 'fireworks.ai', name: 'Fireworks' };
    for (const url of ['https://bit.ly/abc', 'https://apps.apple.com/us/app/id123', 'https://play.google.com/store/apps/details?id=x', 'https://fireworks.onelink.me/abc']) {
      const r = keepBrandAds([makeAd({ id: 'y', advertiser: 'Fireworks AI', advertiser_id: '6', landing_url: url })], fireworks);
      expect(r.matchedBy, url).toBe('name');
      expect(ids(r.ads), url).toEqual(['y']);
    }
  });

  it('keeps none when two advertisers share the exact name and neither is confirmed by domain', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: 'a', platform: 'linkedin', advertiser: 'Modal', advertiser_id: '111' }),
        makeAd({ id: 'b', platform: 'linkedin', advertiser: 'MODAL', advertiser_id: '222' }),
      ],
      modal,
    );
    expect(r.ads).toEqual([]);
    expect(r.dropped).toBe(2);
  });

  it('prefers domain-confirmed groups over an exact-name group', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: 'own', advertiser: 'Modal Labs', advertiser_id: '1', landing_url: 'https://modal.com' }),
        makeAd({ id: 'namesake', advertiser: 'Modal', advertiser_id: '2' }),
      ],
      modal,
    );
    expect(ids(r.ads)).toEqual(['own']);
    expect(r.matchedBy).toBe('domain');
  });

  it('makes ads without an advertiser id prove themselves by their own link', () => {
    const r = keepBrandAds(
      [
        makeAd({ id: 'c', platform: 'linkedin', advertiser: 'Modal', advertiser_id: null, landing_url: 'https://modal.com/x' }),
        makeAd({ id: 'd', platform: 'linkedin', advertiser: 'Modal', advertiser_id: null, landing_url: null }),
      ],
      modal,
    );
    expect(ids(r.ads)).toEqual(['c']);
    expect(r.dropped).toBe(1);
  });

  it('never accepts id-less ads on name alone', () => {
    const r = keepBrandAds([makeAd({ id: 'e', advertiser: 'Modal', advertiser_id: null })], modal);
    expect(r.ads).toEqual([]);
    expect(r.matchedBy).toBeNull();
  });

  it('with no known brand domain, an exact-name group is accepted even if it links to its own site', () => {
    const r = keepBrandAds([makeAd({ id: 'n1', advertiser: 'Nike', advertiser_id: '10', landing_url: 'https://www.nike.com/x' })], { domain: null, name: 'Nike' });
    expect(ids(r.ads)).toEqual(['n1']);
    expect(r.matchedBy).toBe('name');
  });
});
