import { describe, expect, it } from 'vitest';
import {
  firstPartyDomain,
  isSafePublicUrl,
  normalizeGoogle,
  normalizeLinkedin,
  normalizeMeta,
  normalizeTiktok,
  registrableDomain,
} from '../src/worker/core/scrapecreators';
import { googleAds, linkedinAds, metaResults, NOW_MS, tiktokAds } from './fixtures/upstream';

const DAY = 86_400_000;

describe('normalizeMeta', () => {
  const ads = normalizeMeta(metaResults, 'ridge.com', NOW_MS);

  it('normalizes every record with an id and skips the rest', () => {
    expect(ads.map((a) => a.id)).toEqual(['meta:9001', 'meta:9002', 'meta:9003']);
    expect(ads.every((a) => a.platform === 'meta' && a.brand_id === 'ridge.com')).toBe(true);
  });

  it('sets the advertiser and its page id (from the record or the snapshot)', () => {
    expect(ads.map((a) => a.advertiser_id)).toEqual(['101', '101', '101']);
    expect(ads.map((a) => a.advertiser)).toEqual(['Ridge Wallet', 'Ridge Wallet', 'Ridge Wallet']);
  });

  it('maps a video ad: media, CTA, dates and library link', () => {
    const [video] = ads;
    expect(video).toMatchObject({
      status: 'active',
      media_type: 'video',
      media_url: 'https://video.example-cdn.com/9001.mp4',
      thumbnail_url: 'https://img.example-cdn.com/9001.jpg',
      cta: 'Shop now',
      headline: "Your wallet called. It's done.",
      landing_url: 'https://ridge.com/landing',
      format_detail: 'Video',
      ad_library_url: 'https://www.facebook.com/ads/library/?id=9001',
    });
    expect(video!.started_at).toBe(new Date(Math.floor((NOW_MS - 120 * DAY) / 1000) * 1000).toISOString());
  });

  it('prefers the advertiser destination over a Meta canvas link and drops "No button" CTAs', () => {
    const leadForm = ads[1]!;
    expect(leadForm.landing_url).toBe('https://ridge.com/offer');
    expect(leadForm.cta).toBeNull();
    expect(leadForm.started_at).toBe('2026-12-10T00:00:00.000Z');
    expect(leadForm.status).toBe('active');
  });

  it('maps a stopped carousel with card count and end date', () => {
    const carousel = ads[2]!;
    expect(carousel.media_type).toBe('carousel');
    expect(carousel.format_detail).toBe('Carousel · 3 cards');
    expect(carousel.status).toBe('stopped');
    expect(carousel.ended_at).not.toBeNull();
    expect(carousel.landing_url).toBe('https://ridge.com/black');
  });
});

describe('normalizeGoogle', () => {
  const ads = normalizeGoogle(googleAds, 'b', NOW_MS);

  it('uses lastShown within 14 days as the active signal', () => {
    expect(ads.map((a) => a.status)).toEqual(['stopped', 'active']);
    expect(ads[0]!.ended_at).toBe('2026-05-04T17:59:12.000Z');
    expect(ads[1]!.ended_at).toBeNull();
  });

  it('cuts off at 14 whole days since lastShown', () => {
    const at = (days: number) => ({ creativeId: `CR${days}`, format: 'text', lastShown: new Date(NOW_MS - days * DAY).toISOString() });
    expect(normalizeGoogle([at(14), at(15)], 'b', NOW_MS).map((a) => a.status)).toEqual(['active', 'stopped']);
  });

  it('never stands the advertiser name in for a headline', () => {
    expect(ads[0]).toMatchObject({
      id: 'google:CR08567627846124568577',
      advertiser: 'lululemon athletica canada inc.',
      headline: null,
      media_type: 'image',
      format_detail: 'Image ad · Google',
      started_at: '2026-03-11T17:08:22.000Z',
    });
    expect(ads[1]!.format_detail).toBe('Video ad · Google');
  });
});

describe('normalizeLinkedin', () => {
  const ads = normalizeLinkedin(linkedinAds, 'b', NOW_MS);

  it('takes the advertiser id from the company page URL', () => {
    expect(ads.map((a) => a.advertiser_id)).toEqual(['96582348', null, '424242']);
    expect(ads[0]!.advertiser).toBe('CodeAnt AI');
  });

  it('maps a video ad with its thumbnail and CTA', () => {
    expect(ads[0]).toMatchObject({
      id: 'linkedin:1629532086',
      status: 'active',
      media_type: 'video',
      format_detail: 'Video Ad',
      thumbnail_url: 'https://media.licdn.com/dms/image/v2/abc/videocover-high/0/1790425384196',
      cta: 'Join',
      started_at: null,
      landing_url: null,
    });
  });

  it('marks ads with a past end date as stopped unless an explicit active flag says otherwise', () => {
    expect(ads[1]).toMatchObject({ status: 'stopped', ended_at: '2026-11-30T00:00:00.000Z', landing_url: 'https://sunrisegreens.com/teams' });
    expect(ads[2]).toMatchObject({ status: 'active', ended_at: null });
  });
});

describe('normalizeTiktok', () => {
  const ads = normalizeTiktok(tiktokAds, 'b', NOW_MS);

  it('skips records without an id and takes the first business id as advertiser id', () => {
    expect(ads.map((a) => a.id)).toEqual(['tiktok:1871655924410641', 'tiktok:7301']);
    expect(ads.map((a) => a.advertiser_id)).toEqual(['7078923208527618049', '111']);
    expect(ads.map((a) => a.advertiser)).toEqual(['GYMSHARK LTD', 'Ridge Wallet']);
  });

  it('maps a video ad with millisecond timestamps', () => {
    expect(ads[0]).toMatchObject({
      status: 'active',
      media_type: 'video',
      thumbnail_url: 'https://p16-common-sign.tiktokcdn.com/cover.jpg',
      started_at: new Date(1784937600000).toISOString(),
      ended_at: null,
      ad_library_url: 'https://library.tiktok.com/ads/detail/?ad_id=1871655924410641',
    });
  });

  it('only flips to stopped on an explicit inactive marker and parses second-based string timestamps', () => {
    expect(ads[1]).toMatchObject({
      status: 'stopped',
      media_type: 'image',
      thumbnail_url: 'https://p16.tiktokcdn.com/img.jpg',
      started_at: new Date(1765000000 * 1000).toISOString(),
      ended_at: new Date(NOW_MS - 2 * DAY).toISOString(),
      ad_library_url: 'https://library.tiktok.com/ads/detail/?ad_id=7301',
    });
  });
});

describe('firstPartyDomain', () => {
  it('returns null for social, link-in-bio, shortener, app-store and ad-redirect hosts', () => {
    for (const url of [
      'https://bit.ly/x',
      'https://linktr.ee/ridge',
      'https://l.facebook.com/l.php?u=x',
      'https://www.youtube.com/watch?v=1',
      'https://apps.apple.com/us/app/id1',
      'https://play.google.com/store/apps/details?id=x',
      'https://ridge.onelink.me/abc',
      'https://ridge.app.link/x',
      'https://ad.doubleclick.net/x',
      'https://ridge.myclickfunnels.com/offer',
    ]) {
      expect(firstPartyDomain(url), url).toBeNull();
    }
  });

  it('folds subdomains into the registrable domain (public suffix aware)', () => {
    expect(firstPartyDomain('https://shop.Ridge.com/x?utm=1')).toBe('ridge.com');
    expect(firstPartyDomain('https://www.ridge.co.uk/')).toBe('ridge.co.uk');
    expect(firstPartyDomain('https://alpha.myshopify.com/p')).toBe('alpha.myshopify.com');
    // Suffix matching is label-aware: notfacebook.com is not facebook.com.
    expect(firstPartyDomain('https://notfacebook.com')).toBe('notfacebook.com');
  });

  it('rejects non-http and empty input', () => {
    expect(firstPartyDomain('ftp://ridge.com')).toBeNull();
    expect(firstPartyDomain('ridge.com')).toBeNull();
    expect(firstPartyDomain(null)).toBeNull();
    expect(registrableDomain('127.0.0.1')).toBeNull();
    expect(registrableDomain('WWW.Example.COM.')).toBe('example.com');
  });
});

describe('isSafePublicUrl (SSRF guard for landing-page fetches)', () => {
  it('allows ordinary public pages', () => {
    expect(isSafePublicUrl('https://ridge.com/landing')).toBe(true);
    expect(isSafePublicUrl('http://ridge.com:80/x')).toBe(true);
  });

  it('blocks internal, private, credentialed, non-default-port and IPv6 targets', () => {
    for (const url of [
      'http://localhost/',
      'http://127.0.0.1/',
      'http://2130706433/',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5/',
      'http://192.168.1.1/',
      'http://[::1]/',
      'https://user:pass@ridge.com/',
      'https://ridge.com:8443/',
      'https://127.0.0.1.nip.io/',
      'file:///etc/passwd',
      'not a url',
    ]) {
      expect(isSafePublicUrl(url), url).toBe(false);
    }
  });
});
