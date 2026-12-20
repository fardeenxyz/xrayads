import { getDomain, parse as parseHost } from 'tldts';
import { keepBrandAds, type BrandAnchor, type IdentityCheck } from './identity';
import type { Ad, BrandInfo, MediaType, Platform, PlatformStatusKind, ProfileMatch } from '../../shared/types';
import type { RuntimeConfig } from '../env';

export interface PlatformFetchResult {
  platform: Platform;
  status: PlatformStatusKind;
  ads: Ad[];
  latency_ms: number;
  message?: string;
  /**
   * TikTok only: a specific country was requested but the results are NOT filtered by it — TikTok's library has
   * no US coverage (region is omitted for US), or the region code was rejected and the page was retried unfiltered.
   */
  region_unfiltered?: boolean;
  /**
   * The brand-identity check (identity.ts) dropped ads from other advertisers: the list may be missing the brand's
   * own ads past the page, so it never proves an ad stopped and an empty result isn't "no ads".
   */
  identity_filtered?: boolean;
  /**
   * The upstream list goes on past what was kept (another page left after the page cap, or cut to the limit): the
   * list is incomplete, so it never proves an ad stopped.
   */
  truncated?: boolean;
}

/** Neutral notice for a TikTok result that isn't country-filtered (see `region_unfiltered`). */
export const TIKTOK_UNFILTERED_NOTICE = "TikTok results aren't filtered by country for this region.";

export interface FetchAdsArgs {
  brand: BrandInfo;
  platforms: Platform[];
  country?: string;
  limit: number;
}

type Json = Record<string, any>;

/*
 * ScrapeCreators client. Endpoints and field names follow the provider's OpenAPI
 * (https://docs.scrapecreators.com/openapi.json → docs.scrapecreators.com/openapi.json):
 *
 *   Meta      GET /v1/facebook/adLibrary/company/ads     (companyName | pageId, country, status, cursor)
 *   Google    GET /v1/google/company/ads                 (domain | advertiser_id, region, cursor)
 *             GET /v1/google/ad                          (url → variations[].headline/description/allText/destinationUrl)
 *             GET /v1/google/adLibrary/advertisers/search (query, region)
 *   LinkedIn  GET /v1/linkedin/ads/search                (company | keyword | companyId, countries, paginationToken)
 *   TikTok    GET /v1/tiktok/ad-library/search           (advertiser_name | query, region, ad_status, cursor)
 *             GET /v1/tiktok/ad-library/ad               (ad_id → ad_title, landing_page, video_info)
 *   Transcripts: /v1/facebook/adLibrary/ad/transcript (id), /v1/tiktok/video/transcript (url),
 *                /v1/youtube/video/transcript (url)
 *
 * Auth: `x-api-key` header. 4xx/5xx responses cost 0 credits; 5xx/503 are retried once.
 */

/* ------------------------------------------------------------------ */
/* Tiny tolerant helpers                                               */
/* ------------------------------------------------------------------ */

function s(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

function firstString(...vals: unknown[]): string | null {
  for (const v of vals) {
    const str = s(v);
    if (str) return str;
  }
  return null;
}

function pickUrl(obj: unknown, keys: string[]): string | null {
  if (!obj || typeof obj !== 'object') return typeof obj === 'string' ? obj : null;
  const rec = obj as Json;
  for (const k of keys) {
    const v = rec[k];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  for (const v of Object.values(rec)) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

function toIso(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    const ms = v > 1e12 ? v : v * 1000; // unix seconds vs milliseconds
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof v === 'string') {
    const str = v.trim();
    if (/^\d{9,13}$/.test(str)) return toIso(Number(str));
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function isoDaysAgo(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  return Math.floor((nowMs - Date.parse(iso)) / 86_400_000);
}

function mediaFromString(v: string): MediaType {
  const t = v.toLowerCase();
  if (t.includes('video')) return 'video';
  if (t.includes('carousel') || t.includes('multi_images') || t.includes('dco')) return 'carousel';
  if (t.includes('image') || t.includes('meme') || t.includes('photo') || t.includes('static')) return 'image';
  if (t.includes('text')) return 'text';
  return 'unknown';
}

function platformAdId(platform: Platform, externalId: string): string {
  return `${platform}:${externalId}`;
}

/** Meta uses "No button" / "NO_BUTTON" when an ad has no CTA — treat that as no CTA. */
function cleanCta(v: unknown): string | null {
  const c = s(v);
  if (!c) return null;
  if (/^no[ _]?button$/i.test(c) || /^none$/i.test(c)) return null;
  return c;
}

/** Prefer a real advertiser destination over Meta's internal canvas/lead-form links. */
function isInternalAdLink(url: string): boolean {
  return /^https?:\/\/([a-z0-9-]+\.)?(facebook\.com|fb\.com|fb\.me|instagram\.com|adstransparency\.google\.com|linkedin\.com\/ad-library|library\.tiktok\.com)/i.test(url);
}

function firstExternalLink(urls: (string | null | undefined)[]): string | null {
  const valid = urls.map((u) => (u && /^https?:\/\//i.test(u) ? u : null)).filter(Boolean) as string[];
  return valid.find((u) => !isInternalAdLink(u)) ?? valid[0] ?? null;
}

function secondsLabel(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const r = total % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

interface ScResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  /** Raw upstream error text — for internal checks and console.error only, never shown to users. */
  error?: string;
}

function logUpstreamFailure(path: string, status: number, detail: string): void {
  console.error(`[xrayads] ad data ${path} → ${status || 'network'}: ${detail.slice(0, 300)}`);
}

async function scGet<T>(cfg: RuntimeConfig, apiKey: string, path: string, params: Record<string, string | number | undefined>): Promise<ScResponse<T>> {
  const url = new URL(cfg.scrapeCreatorsBaseUrl + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  }
  let lastError = '';
  let lastStatus = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        headers: { 'x-api-key': apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      lastError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      continue;
    }
    if (res.status === 500 || res.status === 503) {
      lastStatus = res.status;
      lastError = `upstream ${res.status}`;
      res.body?.cancel().catch(() => {});
      continue;
    }
    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      lastError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      continue;
    }
    if (!res.ok) {
      let msg = text.slice(0, 240);
      try {
        const j = JSON.parse(text) as Json;
        msg = s(j.error) || s(j.message) || msg;
      } catch {
        /* keep raw text */
      }
      logUpstreamFailure(path, res.status, msg);
      return { ok: false, status: res.status, error: msg };
    }
    if (!text.trim()) return { ok: true, status: res.status, data: {} as T };
    try {
      return { ok: true, status: res.status, data: JSON.parse(text) as T };
    } catch {
      logUpstreamFailure(path, res.status, `non-JSON body: ${text.slice(0, 160)}`);
      return { ok: false, status: res.status, error: 'non-JSON response' };
    }
  }
  logUpstreamFailure(path, lastStatus, lastError || 'network error');
  return { ok: false, status: lastStatus, error: lastError || 'network error' };
}

/** Plain-language, vendor-neutral platform status. Upstream error text is never echoed (it's logged in scGet). */
function describeFailure(platform: Platform, status: number): { kind: PlatformStatusKind; message: string } {
  const name = PLATFORM_NAMES[platform] ?? platform;
  if (status === 401 || status === 403) return { kind: 'error', message: 'The ad data API key was rejected' };
  if (status === 402) return { kind: 'error', message: 'Ad data credits are used up' };
  if (status === 429) return { kind: 'error', message: 'Too many requests right now — try again shortly' };
  if (status === 404) return { kind: 'unavailable', message: `The ${name} ad library lookup isn't available` };
  if (status === 400 || status === 422) return { kind: 'unavailable', message: `No ${name} lookup possible for this brand` };
  if (status === 0) return { kind: 'error', message: `Couldn't reach the ${name} ad library — try again shortly` };
  return { kind: 'error', message: `The ${name} ad library had a temporary error — try again shortly` };
}

const PLATFORM_NAMES: Record<Platform, string> = { meta: 'Meta', google: 'Google', tiktok: 'TikTok', linkedin: 'LinkedIn' };

/* ------------------------------------------------------------------ */
/* Normalizers (one per platform, tolerant to upstream shape drift)    */
/* ------------------------------------------------------------------ */

export function normalizeMeta(results: Json[], brandId: string, nowMs: number): Ad[] {
  const ads: Ad[] = [];
  for (const r of results) {
    const id = s(r.ad_archive_id) || s(r.id);
    if (!id) continue;
    const snap: Json = r.snapshot ?? {};
    const videos: Json[] = Array.isArray(snap.videos) ? snap.videos : [];
    const images: Json[] = Array.isArray(snap.images) ? snap.images : [];
    const cards: Json[] = Array.isArray(snap.cards) ? snap.cards : [];
    const formatRaw = s(snap.display_format).toUpperCase();
    let mediaType: MediaType = mediaFromString(formatRaw || (videos.length ? 'video' : images.length ? 'image' : ''));
    if (mediaType !== 'video' && (cards.length > 0 || images.length > 1 || formatRaw === 'MULTI_IMAGES')) mediaType = 'carousel';

    const video = videos[0];
    const image = images[0] ?? cards[0];
    const media_url = firstString(video?.video_sd_url, video?.video_hd_url, pickUrl(image, ['original_image_url', 'resized_image_url', 'image_url', 'url']));
    // The page's profile picture is not the ad's creative: without a video still or image, there is no preview.
    const thumbnail_url = firstString(video?.video_preview_image_url, pickUrl(image, ['resized_image_url', 'original_image_url', 'image_url', 'url']));
    const body = s(snap.body?.text) || (Array.isArray(snap.extra_texts) ? snap.extra_texts.filter(Boolean).join('\n') : '');
    const started = toIso(r.start_date) ?? toIso(r.start_date_string);
    const ended = toIso(r.end_date) ?? toIso(r.end_date_string);
    const isActive = r.is_active === true || (r.is_active === undefined && !ended);
    const extraLinks: string[] = Array.isArray(snap.extra_links) ? snap.extra_links : [];
    const landing = firstExternalLink([snap.link_url, ...extraLinks, ...cards.map((c) => c?.link_url)]);

    const count = cards.length || (formatRaw === 'MULTI_IMAGES' ? images.length : 0);
    const fmt = mediaType === 'video' ? 'Video' : mediaType === 'carousel' ? `Carousel${count > 1 ? ` · ${count} cards` : ''}` : mediaType === 'image' ? 'Image' : 'Ad';
    ads.push({
      id: platformAdId('meta', id),
      external_id: id,
      brand_id: brandId,
      platform: 'meta',
      status: isActive ? 'active' : 'stopped',
      started_at: started,
      ended_at: ended,
      days_running: null,
      copy: body,
      headline: firstString(snap.title),
      cta: cleanCta(snap.cta_text),
      landing_url: landing,
      media_type: mediaType,
      media_url,
      thumbnail_url,
      transcript: null,
      ad_library_url: firstString(r.url, `https://www.facebook.com/ads/library/?id=${id}`),
      format_detail: fmt,
      advertiser: firstString(snap.page_name, r.page_name),
      advertiser_id: firstString(r.page_id, snap.page_id),
    });
  }
  return ads;
}

export function normalizeGoogle(items: Json[], brandId: string, nowMs: number): Ad[] {
  const ads: Ad[] = [];
  for (const r of items) {
    const id = s(r.creativeId) || s(r.creative_id) || s(r.id);
    if (!id) continue;
    const formatRaw = s(r.format).toLowerCase();
    const mediaType: MediaType = formatRaw.includes('video') ? 'video' : formatRaw.includes('image') ? 'image' : formatRaw.includes('text') ? 'text' : 'unknown';
    const started = toIso(r.firstShown) ?? toIso(r.first_shown);
    const lastShown = toIso(r.lastShown) ?? toIso(r.last_shown);
    const lastDays = isoDaysAgo(lastShown, nowMs);
    // The list endpoint doesn't expose an active flag: treat ads shown in the last 14 days as active.
    const active = lastDays == null || lastDays <= 14;
    const advertiser = firstString(r.advertiserName, r.advertiser_name) ?? '';
    const label = formatRaw ? `${formatRaw.charAt(0).toUpperCase()}${formatRaw.slice(1)} ad` : 'Ad';
    ads.push({
      id: platformAdId('google', id),
      external_id: id,
      brand_id: brandId,
      platform: 'google',
      status: active ? 'active' : 'stopped',
      started_at: started,
      ended_at: active ? null : lastShown,
      days_running: null,
      copy: s(r.text) || s(r.description) || s(r.adText),
      // The list endpoint has no headline; never stand the advertiser name in for one.
      headline: firstString(r.headline),
      cta: firstString(r.cta),
      landing_url: firstString(r.landingUrl, r.destinationUrl),
      media_type: mediaType,
      media_url: firstString(r.imageUrl, r.image_url, r.videoUrl, r.video_url),
      thumbnail_url: firstString(r.imageUrl, r.image_url, r.thumbnailUrl),
      transcript: null,
      ad_library_url: firstString(r.adUrl, r.ad_url, r.url),
      format_detail: `${label} · Google`,
      advertiser: advertiser || null,
    });
  }
  return ads;
}

export function normalizeLinkedin(items: Json[], brandId: string, nowMs: number): Ad[] {
  const ads: Ad[] = [];
  for (const r of items) {
    const id = s(r.id) || s(r.adId);
    if (!id) continue;
    const video = firstString(r.video, pickUrl(r.videoSources?.[0], ['src']), pickUrl(r.organicVideo, ['url']));
    const carousel: string[] = Array.isArray(r.carouselImages)
      ? (r.carouselImages.map((c: unknown) => (typeof c === 'string' ? c : pickUrl(c, ['url', 'src', 'image']))).filter(Boolean) as string[])
      : [];
    const thumb = firstString(Array.isArray(r.thumbnailSources) ? r.thumbnailSources[0] : null, r.thumbnail, r.image, carousel[0]);
    const adType = s(r.adType) || s(r.creativeType);
    const t = adType.toLowerCase();
    let mediaType: MediaType = video || t.includes('video') ? 'video' : carousel.length || t.includes('carousel') ? 'carousel' : r.image || thumb || t.includes('image') ? 'image' : t.includes('text') ? 'text' : 'unknown';
    const started = toIso(r.startDate) ?? toIso(r.start_date);
    const ended = toIso(r.endDate) ?? toIso(r.end_date);
    const active = linkedinActive(r, ended, nowMs);
    ads.push({
      id: platformAdId('linkedin', id),
      external_id: id,
      brand_id: brandId,
      platform: 'linkedin',
      status: active ? 'active' : 'stopped',
      started_at: started,
      ended_at: active ? null : ended,
      days_running: null,
      copy: s(r.description) || s(r.text) || '',
      headline: firstString(r.headline, r.title),
      cta: firstString(r.cta, r.callToAction),
      landing_url: firstString(r.destinationUrl, r.landingPage, r.landing_page),
      media_type: mediaType,
      media_url: firstString(video, r.image, carousel[0]),
      thumbnail_url: thumb,
      transcript: null,
      ad_library_url: firstString(r.url, `https://www.linkedin.com/ad-library/detail/${id}`),
      format_detail: adType || (mediaType === 'carousel' ? `Carousel${carousel.length ? ` · ${carousel.length} cards` : ''}` : mediaType === 'video' ? 'Video ad' : 'LinkedIn ad'),
      advertiser: firstString(r.advertiser, r.poster, r.promotedBy),
      advertiser_id: /\/company\/(\d+)/.exec(s(r.advertiserLinkedinPage))?.[1] ?? null,
    });
  }
  return ads;
}

/**
 * TikTok Ads Library records (GET /v1/tiktok/ad-library/search):
 * { id, url, name, first_shown_date (ms), last_shown_date (ms), videos: [{ video_url, cover_img }],
 *   image_urls: [], type, estimated_audience, impression, spent }
 * The list endpoint has no ad copy — `/v1/tiktok/ad-library/ad?ad_id=` adds ad_title + landing_page.
 */
export function normalizeTiktok(items: Json[], brandId: string, nowMs: number): Ad[] {
  const ads: Ad[] = [];
  for (const r of items) {
    const id = s(r.id) || s(r.ad_id);
    if (!id) continue;
    const videos: Json[] = Array.isArray(r.videos) ? r.videos : [];
    const video = videos[0];
    const videoUrl = firstString(video?.video_url, pickUrl(video?.video_url, ['540p', '720p']), r.video_url);
    const cover = firstString(video?.cover_img, video?.cover, pickUrl(r.video_info, ['cover']));
    const images: string[] = Array.isArray(r.image_urls) ? r.image_urls.filter((x: unknown) => typeof x === 'string') : [];
    const started = toIso(r.first_shown_date) ?? toIso(r.first_shown) ?? toIso(r.start_date);
    const lastShown = toIso(r.last_shown_date) ?? toIso(r.end_date);
    // We request ad_status=active, so trust that filter: only an explicit inactive marker flips the status.
    const inactiveMarker = r.is_active === false || /inactive|stopped/i.test(s(r.ad_status) || s(r.status));
    const active = !inactiveMarker;
    const copy = firstString(r.ad_title, r.ad_text, r.text, r.video_description) ?? '';
    const mediaType: MediaType = videoUrl || videos.length ? 'video' : images.length ? 'image' : copy ? 'text' : 'unknown';
    ads.push({
      id: platformAdId('tiktok', id),
      external_id: id,
      brand_id: brandId,
      platform: 'tiktok',
      status: active ? 'active' : 'stopped',
      started_at: started,
      ended_at: active ? null : lastShown,
      days_running: null,
      copy,
      headline: firstString(r.brand_name, r.headline),
      cta: firstString(r.cta, r.call_to_action),
      landing_url: firstString(r.landing_page, r.landing_url),
      media_type: mediaType,
      media_url: videoUrl,
      thumbnail_url: cover ?? images[0] ?? null,
      transcript: null,
      ad_library_url: firstString(r.url, r.ad_url, `https://library.tiktok.com/ads/detail/?ad_id=${id}`),
      format_detail: mediaType === 'video' ? 'Video' : mediaType === 'image' ? 'Image' : 'TikTok ad',
      advertiser: firstString(r.name, r.advertiser_name, r.brand_name),
      advertiser_id: firstString(r.adv_biz_ids, r.advertiser_id)?.split(',')[0]?.trim() || null,
    });
  }
  return ads;
}

/* ------------------------------------------------------------------ */
/* Per-platform fetchers                                               */
/* ------------------------------------------------------------------ */

async function fetchMeta(cfg: RuntimeConfig, apiKey: string, args: FetchAdsArgs, started: number): Promise<PlatformFetchResult> {
  // Docs: companyName is a convenience lookup (pageId is more precise). Pagination via cursor, max 2 pages.
  const collected: Json[] = [];
  let cursor: string | undefined;
  let more = false;
  for (let page = 0; page < 2 && collected.length < args.limit; page++) {
    // pageId (from a discovery candidate) selects the exact Page; companyName is the fallback for name lookups.
    const pageId = args.brand.profiles?.meta?.id ?? args.brand.meta_page_id ?? undefined;
    const res = await scGet<Json>(cfg, apiKey, '/v1/facebook/adLibrary/company/ads', {
      pageId,
      companyName: pageId ? undefined : args.brand.display_name || args.brand.query,
      country: args.country && args.country !== 'ALL' ? args.country : 'ALL',
      status: 'ACTIVE',
      cursor,
    });
    if (!res.ok) {
      const f = describeFailure('meta', res.status);
      return { platform: 'meta', status: f.kind, ads: [], latency_ms: Date.now() - started, message: f.message };
    }
    const results: Json[] = Array.isArray(res.data?.results) ? res.data!.results : Array.isArray(res.data?.ads) ? res.data!.ads : [];
    collected.push(...results);
    cursor = s(res.data?.cursor) || undefined;
    more = Boolean(cursor) && results.length > 0;
    if (!cursor || results.length === 0) break;
  }
  const truncated = more || collected.length > args.limit;
  const fetched = normalizeMeta(collected.slice(0, args.limit), args.brand.id, Date.now());
  // A name lookup can land on another page ("Modal" → "Moda Latina"): keep only ads that are provably the brand's.
  const check = args.brand.profiles?.meta?.id || args.brand.meta_page_id ? null : keepBrandAds(fetched, brandAnchor(args.brand));
  const ads = check ? check.ads : fetched;
  return {
    platform: 'meta',
    identity_filtered: (check?.dropped ?? 0) > 0,
    truncated,
    status: ads.length ? 'ok' : 'empty',
    ads,
    latency_ms: Date.now() - started,
    message: identityMessage('Meta', check, args.brand) ?? (ads.length ? undefined : 'No active Meta ads found for this company name'),
  };
}

async function fetchGoogle(cfg: RuntimeConfig, apiKey: string, args: FetchAdsArgs, started: number): Promise<PlatformFetchResult> {
  const picked = args.brand.profiles?.google?.id;
  // A picked advertiser is exact; otherwise the domain (or a name search) decides.
  let domain = picked ? undefined : (args.brand.domain ?? undefined);
  let advertiserId: string | undefined = picked;
  const region = args.country && args.country !== 'ALL' ? args.country : undefined;
  if (!domain && !advertiserId) {
    // Advertiser search: `query` is required; `region` defaults to US upstream, so pass the requested country when given.
    const search = await scGet<Json>(cfg, apiKey, '/v1/google/adLibrary/advertisers/search', { query: args.brand.display_name || args.brand.query, region });
    if (!search.ok) {
      const f = describeFailure('google', search.status);
      return { platform: 'google', status: f.kind, ads: [], latency_ms: Date.now() - started, message: f.message };
    }
    const advertisers: Json[] = Array.isArray(search.data?.advertisers) ? search.data!.advertisers : [];
    const websites: Json[] = Array.isArray(search.data?.websites) ? search.data!.websites : [];
    advertiserId = firstString(advertisers[0]?.advertiser_id, advertisers[0]?.id) ?? undefined;
    domain = firstString(websites[0]?.domain, advertisers[0]?.domain) ?? undefined;
    if (!advertiserId && !domain) {
      return { platform: 'google', status: 'empty', ads: [], latency_ms: Date.now() - started, message: 'No Google advertiser matched this brand' };
    }
  }
  // List endpoint (1 credit): IDs, previews, firstShown/lastShown. get_ad_details=true costs 25 credits — we enrich
  // only the top ads afterwards with /v1/google/ad (1 credit each) instead.
  const collected: Json[] = [];
  let cursor: string | undefined;
  let more = false;
  for (let page = 0; page < 2 && collected.length < args.limit; page++) {
    const res = await scGet<Json>(cfg, apiKey, '/v1/google/company/ads', {
      domain,
      advertiser_id: domain ? undefined : advertiserId,
      region,
      cursor,
    });
    if (!res.ok) {
      const f = describeFailure('google', res.status);
      return { platform: 'google', status: f.kind, ads: [], latency_ms: Date.now() - started, message: f.message };
    }
    const ads: Json[] = Array.isArray(res.data?.ads) ? res.data!.ads : Array.isArray(res.data?.results) ? res.data!.results : [];
    collected.push(...ads);
    cursor = s(res.data?.cursor) || undefined;
    more = Boolean(cursor) && ads.length > 0;
    if (!cursor || ads.length === 0) break;
  }
  const normalized = normalizeGoogle(collected.slice(0, args.limit), args.brand.id, Date.now());
  return {
    platform: 'google',
    truncated: more || collected.length > args.limit,
    status: normalized.length ? 'ok' : 'empty',
    ads: normalized,
    latency_ms: Date.now() - started,
    message: normalized.length ? undefined : 'No public Google/YouTube ads found for this domain',
  };
}

async function fetchLinkedin(cfg: RuntimeConfig, apiKey: string, args: FetchAdsArgs, started: number): Promise<PlatformFetchResult> {
  const collected: Json[] = [];
  let token: string | undefined;
  let more = false;
  for (let page = 0; page < 2 && collected.length < args.limit; page++) {
    const companyId = args.brand.profiles?.linkedin?.id;
    const res = await scGet<Json>(cfg, apiKey, '/v1/linkedin/ads/search', {
      companyId,
      company: companyId ? undefined : args.brand.display_name || args.brand.query,
      countries: args.country && args.country !== 'ALL' ? args.country : undefined,
      paginationToken: token,
    });
    if (!res.ok) {
      const f = describeFailure('linkedin', res.status);
      return { platform: 'linkedin', status: f.kind, ads: [], latency_ms: Date.now() - started, message: f.message };
    }
    const ads: Json[] = Array.isArray(res.data?.ads) ? res.data!.ads : Array.isArray(res.data?.results) ? res.data!.results : [];
    collected.push(...ads);
    more = false;
    if (res.data?.isLastPage !== false) break;
    token = s(res.data?.paginationToken) || undefined;
    more = Boolean(token) && ads.length > 0;
    if (!token || ads.length === 0) break;
  }
  const fetched = normalizeLinkedin(collected.slice(0, args.limit), args.brand.id, Date.now());
  // The company search matches name substrings ("Modal" → MODAL, Modality…): keep the brand's own company page.
  const liCheck = args.brand.profiles?.linkedin?.id ? null : keepBrandAds(fetched, brandAnchor(args.brand));
  const normalized = liCheck ? liCheck.ads : fetched;
  const liMessage = identityMessage('LinkedIn', liCheck, args.brand);
  return {
    platform: 'linkedin',
    identity_filtered: (liCheck?.dropped ?? 0) > 0,
    truncated: more || collected.length > args.limit,
    status: normalized.length ? 'ok' : 'empty',
    ads: normalized,
    latency_ms: Date.now() - started,
    message: liMessage ?? (normalized.length ? undefined : 'No LinkedIn ads found — common for consumer brands; LinkedIn skews B2B'),
  };
}

/**
 * TikTok Ads Library (GET /v1/tiktok/ad-library/search).
 * Exactly one of `advertiser_name` or `query` is required. `region` takes ISO codes, comma-separated, or "all";
 * US is not supported by TikTok's ad library (passing it returns 400), so we omit region for US/ALL and retry
 * without region if the provider rejects the code.
 */
async function fetchTiktok(cfg: RuntimeConfig, apiKey: string, args: FetchAdsArgs, started: number): Promise<PlatformFetchResult> {
  const country = (args.country || 'ALL').toUpperCase();
  const region = country !== 'ALL' && country !== 'US' ? country : undefined;
  const collected: Json[] = [];
  let cursor: string | undefined;
  let regionAllowed = region !== undefined;
  // A specific country was asked for but TikTok can't filter by it (no US coverage) — results span all regions.
  let regionUnfiltered = country !== 'ALL' && region === undefined;
  let more = false;
  for (let page = 0; page < 2 && collected.length < args.limit; page++) {
    const tiktokPick = args.brand.profiles?.tiktok;
    const query: Record<string, string | number | undefined> = {
      // A picked advertiser: its exact name + business id select that entity (TikTok ignores ids without the name).
      advertiser_name: tiktokPick?.name || args.brand.display_name || args.brand.query,
      adv_biz_ids: tiktokPick?.id,
      ad_status: 'active',
      region: regionAllowed ? region : undefined,
      cursor,
    };
    let res = await scGet<Json>(cfg, apiKey, '/v1/tiktok/ad-library/search', query);
    if (!res.ok && res.status === 400 && regionAllowed) {
      // Unsupported region code — retry the same page without a region filter (defaults to all supported countries).
      regionAllowed = false;
      regionUnfiltered = true;
      res = await scGet<Json>(cfg, apiKey, '/v1/tiktok/ad-library/search', { ...query, region: undefined });
    }
    if (!res.ok) {
      const f = describeFailure('tiktok', res.status);
      const unavailable = res.status === 404 || (/ad.?library/i.test(res.error ?? '') && res.status === 400);
      return {
        platform: 'tiktok',
        status: unavailable ? 'unavailable' : f.kind,
        ads: [],
        latency_ms: Date.now() - started,
        message: res.status === 404 ? "The TikTok ad library lookup isn't available right now" : f.message,
      };
    }
    const ads: Json[] = Array.isArray(res.data?.ads) ? res.data!.ads : Array.isArray(res.data?.results) ? res.data!.results : [];
    collected.push(...ads);
    cursor = res.data?.has_more ? s(res.data?.cursor) || undefined : undefined;
    more = Boolean(cursor) && ads.length > 0;
    if (!cursor || ads.length === 0) break;
  }
  const fetched = normalizeTiktok(collected.slice(0, args.limit), args.brand.id, Date.now());
  // TikTok resolves the name through its typeahead and falls back to a name search: keep the brand's own advertiser.
  const ttCheck = args.brand.profiles?.tiktok?.id ? null : keepBrandAds(fetched, brandAnchor(args.brand));
  const normalized = ttCheck ? ttCheck.ads : fetched;
  const ttMessage = identityMessage('TikTok', ttCheck, args.brand);
  const unfiltered = regionUnfiltered && normalized.length > 0;
  return {
    platform: 'tiktok',
    identity_filtered: (ttCheck?.dropped ?? 0) > 0,
    truncated: more || collected.length > args.limit,
    status: normalized.length ? 'ok' : 'empty',
    ads: normalized,
    latency_ms: Date.now() - started,
    // Surfaced in the platform status (and Markdown coverage) even before the engine turns the flag into a notice.
    message: ttMessage ?? (normalized.length ? (unfiltered ? TIKTOK_UNFILTERED_NOTICE : undefined) : 'No active TikTok ads found for this advertiser'),
    ...(unfiltered ? { region_unfiltered: true } : {}),
  };
}

/** The brand's identity anchor for name lookups: its website's registrable domain and its name. */
function brandAnchor(brand: BrandInfo): BrandAnchor {
  const host = brand.domain ? normalizeHost(brand.domain) : null;
  return { domain: host ? registrableDomain(host) : null, name: brand.display_name || brand.query };
}

function normalizeHost(domain: string): string | null {
  const d = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] ?? '';
  return d || null;
}

/** Plain-language status when the identity check dropped someone else's ads (or everything). */
function identityMessage(platform: string, check: IdentityCheck | null, brand: BrandInfo): string | undefined {
  if (!check || check.dropped === 0) return undefined;
  const who = brand.domain ?? brand.display_name;
  if (check.ads.length === 0) return `No ${platform} advertiser matched ${who} — pick the exact profile to include it`;
  return `${check.dropped} ad${check.dropped === 1 ? '' : 's'} from other advertisers with a similar name left out`;
}

/** Fetch every requested platform in parallel. One failing platform never fails the others. */
export async function fetchPlatforms(cfg: RuntimeConfig, apiKey: string, args: FetchAdsArgs): Promise<PlatformFetchResult[]> {
  const tasks = args.platforms.map(async (platform): Promise<PlatformFetchResult> => {
    const started = Date.now();
    try {
      switch (platform) {
        case 'meta':
          return await fetchMeta(cfg, apiKey, args, started);
        case 'google':
          return await fetchGoogle(cfg, apiKey, args, started);
        case 'linkedin':
          return await fetchLinkedin(cfg, apiKey, args, started);
        case 'tiktok':
          return await fetchTiktok(cfg, apiKey, args, started);
        default:
          return { platform, status: 'unavailable', ads: [], latency_ms: 0, message: 'Unknown platform' };
      }
    } catch (err) {
      console.error(`[xrayads] ${platform} fetch failed`, err);
      const name = PLATFORM_NAMES[platform] ?? platform;
      return { platform, status: 'error', ads: [], latency_ms: Date.now() - started, message: `The ${name} ad library had a temporary error — try again shortly` };
    }
  });
  return Promise.allSettled(tasks).then((settled) =>
    settled.map((r, i) =>
      r.status === 'fulfilled' ? r.value : { platform: args.platforms[i]!, status: 'error' as PlatformStatusKind, ads: [], latency_ms: 0, message: 'Unexpected failure' },
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Profile search (the picker): one call per platform, 1 credit each   */
/* ------------------------------------------------------------------ */

const MAX_PROFILE_MATCHES = 6;

function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

export type ProfileSearchOutcome = { ok: true; matches: ProfileMatch[]; domains?: string[] } | { ok: false; status: number; message: string };

function searchFailure(platform: Platform, status: number): ProfileSearchOutcome {
  return { ok: false, status, message: describeFailure(platform, status).message };
}

/** Meta pages by name (GET /v1/facebook/adLibrary/search/companies): page id, avatar, likes, Instagram handle. */
export async function searchMetaPages(cfg: RuntimeConfig, apiKey: string, query: string): Promise<ProfileSearchOutcome> {
  const res = await scGet<Json>(cfg, apiKey, '/v1/facebook/adLibrary/search/companies', { query });
  if (!res.ok) return searchFailure('meta', res.status);
  const rows: Json[] = Array.isArray(res.data?.searchResults) ? res.data!.searchResults : [];
  const matches: ProfileMatch[] = [];
  for (const r of rows) {
    const id = s(r.page_id);
    const name = s(r.name);
    if (!id || !name || r.page_is_deleted === true) continue;
    const likes = Number(r.likes);
    const detail = [s(r.category), Number.isFinite(likes) && likes > 0 ? `${compactNumber(likes)} likes` : '', s(r.ig_username) ? `@${s(r.ig_username)}` : ''].filter(Boolean).join(' · ');
    matches.push({
      platform: 'meta',
      id,
      name,
      image: firstString(r.image_uri),
      detail: detail || null,
      verified: /^(BLUE_|GRAY_|GREY_)?VERIFIED$/i.test(s(r.verification)),
      url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&view_all_page_id=${encodeURIComponent(id)}`,
    });
    if (matches.length >= MAX_PROFILE_MATCHES) break;
  }
  return { ok: true, matches };
}

/** Google advertisers by name (GET /v1/google/adLibrary/advertisers/search): advertiser id, region, ads estimate. */
export async function searchGoogleAdvertisers(cfg: RuntimeConfig, apiKey: string, query: string, country: string): Promise<ProfileSearchOutcome> {
  const region = country && country !== 'ALL' ? country : undefined;
  const res = await scGet<Json>(cfg, apiKey, '/v1/google/adLibrary/advertisers/search', { query, region });
  if (!res.ok) return searchFailure('google', res.status);
  const rows: Json[] = Array.isArray(res.data?.advertisers) ? res.data!.advertisers : [];
  const sites: string[] = (Array.isArray(res.data?.websites) ? res.data!.websites : []).map((w: Json) => s(w?.domain).toLowerCase()).filter(Boolean);
  const matches: ProfileMatch[] = rows
    .map((r): ProfileMatch | null => {
      const id = s(r.advertiser_id) || s(r.id);
      const name = s(r.name);
      if (!id || !name) return null;
      const ads = Number(r.number_of_ads_estimate);
      const detail = [s(r.region), Number.isFinite(ads) && ads > 0 ? `~${compactNumber(ads)} ads` : ''].filter(Boolean).join(' · ');
      return {
        platform: 'google',
        id,
        name,
        image: null,
        detail: detail || null,
        verified: false,
        url: `https://adstransparency.google.com/advertiser/${encodeURIComponent(id)}`,
        // Google returns no logo: the site icon of the matching website stands in for one.
        domain: guessAdvertiserDomain(name, sites, s(r.region)),
      };
    })
    .filter((m): m is ProfileMatch => m !== null)
    // Most ads first: the brand's main advertiser account usually leads.
    .sort((a, b) => adsEstimate(b) - adsEstimate(a))
    .slice(0, MAX_PROFILE_MATCHES);
  return { ok: true, matches, domains: sites.slice(0, 8) };
}

/** Trailing corporate words dropped before comparing an advertiser name with a domain ("Fireworks AI, Inc." → "fireworks"). */
const NAME_SUFFIXES = new Set([
  'inc', 'incorporated', 'llc', 'llp', 'lp', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company', 'plc', 'pty', 'pte', 'gmbh', 'ag', 'sa', 'sas', 'srl', 'bv', 'nv', 'kk',
  'labs', 'lab', 'ai', 'hq', 'io', 'app', 'technologies', 'technology', 'tech', 'software', 'group', 'holdings',
]);

/** The advertiser name itself as a website, when it is one with a real public suffix ("fireworks.bg", "www.Baseten.co"). */
function domainInName(name: string): string | null {
  const host = name.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  const p = parseHost(host);
  return p.isIcann && !p.isIp && p.domain ? p.domain : null;
}

/**
 * Best-guess website for an advertiser that comes back without a logo: its name, or its core name without
 * corporate suffixes, must equal the label of a domain Google lists for the query ("Fireworks AI" ↔ fireworks.ai,
 * "Baseten Labs Inc." ↔ baseten.co). A shared first word alone ("Apple Leisure Group" vs apple.com) doesn't count.
 * When several domains match: a TLD the name ended with ("… AI" → .ai), then the advertiser's country, then .com,
 * then Google's order.
 */
function guessAdvertiserDomain(name: string, sites: string[], region: string): string | null {
  const own = domainInName(name);
  if (own) return own;
  const words = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const core = [...words];
  const stripped: string[] = [];
  while (core.length > 1 && NAME_SUFFIXES.has(core[core.length - 1]!)) stripped.push(core.pop()!);
  const keys = new Set([words.join(''), core.join('')].filter((k) => k.length >= 2));
  const cc = region.toLowerCase() === 'gb' ? 'uk' : region.toLowerCase();
  let best: { domain: string; score: number } | null = null;
  for (const site of sites) {
    const p = parseHost(site);
    if (!p.domain || !p.domainWithoutSuffix || !p.publicSuffix || !keys.has(p.domainWithoutSuffix.replace(/[^a-z0-9]/g, ''))) continue;
    const tld = p.publicSuffix.split('.').pop() ?? '';
    const score = (stripped.includes(tld) ? 4 : 0) + (cc && (tld === cc || (cc === 'us' && tld === 'com')) ? 2 : 0) + (tld === 'com' ? 1 : 0);
    if (!best || score > best.score) best = { domain: p.domain, score };
  }
  return best?.domain ?? null;
}

function adsEstimate(m: ProfileMatch): number {
  const n = /~([\d.]+)([KM]?) ads/.exec(m.detail ?? '');
  if (!n) return 0;
  return Number(n[1]) * (n[2] === 'M' ? 1_000_000 : n[2] === 'K' ? 1_000 : 1);
}

/**
 * LinkedIn companies by name: the ad search by company returns ads, so advertisers are grouped by their company
 * page (the id `companyId` fetches by), with a logo and how many of the sampled ads are theirs.
 */
export async function searchLinkedinCompanies(cfg: RuntimeConfig, apiKey: string, query: string, country: string): Promise<ProfileSearchOutcome> {
  const res = await scGet<Json>(cfg, apiKey, '/v1/linkedin/ads/search', { company: query, countries: country && country !== 'ALL' ? country : undefined });
  if (!res.ok) return searchFailure('linkedin', res.status);
  const rows: Json[] = Array.isArray(res.data?.ads) ? res.data!.ads : Array.isArray(res.data?.results) ? res.data!.results : [];
  const byId = new Map<string, { match: ProfileMatch; ads: number }>();
  for (const r of rows) {
    const page = s(r.advertiserLinkedinPage);
    const id = /\/company\/(\d+)/.exec(page)?.[1] ?? '';
    const name = s(r.advertiser) || s(r.poster);
    if (!id || !name) continue;
    const entry = byId.get(id);
    if (entry) entry.ads++;
    else byId.set(id, { ads: 1, match: { platform: 'linkedin', id, name, image: firstString(r.advertiserLogo), detail: null, verified: false, url: page || null } });
  }
  const matches = [...byId.values()]
    .sort((a, b) => b.ads - a.ads)
    .slice(0, MAX_PROFILE_MATCHES)
    .map(({ match, ads }) => ({ ...match, detail: `${ads} recent ad${ads === 1 ? '' : 's'} in the search` }));
  return { ok: true, matches };
}

/** TikTok advertisers by name: the ad library resolves the name through TikTok's typeahead to business ids. */
export async function searchTiktokAdvertisers(cfg: RuntimeConfig, apiKey: string, query: string, country: string): Promise<ProfileSearchOutcome> {
  const upper = (country || 'ALL').toUpperCase();
  const region = upper !== 'ALL' && upper !== 'US' ? upper : undefined;
  const res = await scGet<Json>(cfg, apiKey, '/v1/tiktok/ad-library/search', { advertiser_name: query, region });
  if (!res.ok) return searchFailure('tiktok', res.status);
  const rows: Json[] = Array.isArray(res.data?.advertiser_matches) ? res.data!.advertiser_matches : [];
  const total = Number(res.data?.total);
  const matches: ProfileMatch[] = [];
  for (const r of rows) {
    const id = String(r?.ids ?? '').split(',')[0]?.trim() ?? '';
    const name = s(r?.name);
    if (!id || !name) continue;
    matches.push({
      platform: 'tiktok',
      id,
      name,
      image: null,
      detail: matches.length === 0 && Number.isFinite(total) && total > 0 ? `~${compactNumber(total)} ads` : null,
      verified: false,
      url: `https://library.tiktok.com/ads?region=all&adv_name=${encodeURIComponent(name)}&adv_biz_ids=${encodeURIComponent(id)}`,
      // TikTok returns no avatar; advertisers registered under their website ("fireworks.bg") get its site icon.
      domain: domainInName(name),
    });
    if (matches.length >= MAX_PROFILE_MATCHES) break;
  }
  return { ok: true, matches };
}

/* ------------------------------------------------------------------ */
/* Detail enrichment (1 credit each, best-effort, applied to top ads)  */
/* ------------------------------------------------------------------ */

/** Google ad details (GET /v1/google/ad?url=…): variations[0] carries headline, description, allText, destinationUrl. */
export async function fetchGoogleAdDetail(cfg: RuntimeConfig, apiKey: string, adUrl: string): Promise<{ copy: string; headline: string | null; landing_url: string | null; image_url: string | null } | null> {
  const res = await scGet<Json>(cfg, apiKey, '/v1/google/ad', { url: adUrl });
  if (!res.ok || !res.data) return null;
  const variations: Json[] = Array.isArray(res.data.variations) ? res.data.variations : [];
  const v = variations[0] ?? {};
  const copy = firstString(v.allText, v.description, res.data.description, res.data.text) ?? '';
  const headline = firstString(v.headline, res.data.headline);
  const landing = firstString(v.destinationUrl, res.data.destinationUrl);
  const image = firstString(v.imageUrl, res.data.imageUrl);
  if (!copy && !headline && !landing) return null;
  return { copy, headline, landing_url: landing, image_url: image };
}

/** TikTok ad details (GET /v1/tiktok/ad-library/ad?ad_id=…): ad_title (the ad copy), landing_page, video_info. */
export async function fetchTiktokAdDetail(cfg: RuntimeConfig, apiKey: string, adId: string): Promise<{ copy: string; brand: string | null; landing_url: string | null; media_url: string | null; thumbnail_url: string | null; duration: number | null } | null> {
  const res = await scGet<Json>(cfg, apiKey, '/v1/tiktok/ad-library/ad', { ad_id: adId });
  if (!res.ok || !res.data) return null;
  const info: Json = res.data.video_info ?? {};
  const videoUrl = typeof info.video_url === 'object' && info.video_url ? firstString(info.video_url['540p'], info.video_url['720p']) : firstString(info.video_url);
  const copy = firstString(res.data.ad_title, res.data.ad_text) ?? '';
  const landing = firstString(res.data.landing_page);
  const cover = firstString(info.cover);
  const duration = typeof info.duration === 'number' && Number.isFinite(info.duration) ? info.duration : null;
  if (!copy && !landing && !videoUrl && !cover) return null;
  return { copy, brand: firstString(res.data.brand_name), landing_url: landing, media_url: videoUrl, thumbnail_url: cover, duration };
}

/* ------------------------------------------------------------------ */
/* Transcripts & page text                                             */
/* ------------------------------------------------------------------ */

/** Turn WEBVTT / SRT caption text into plain "M:SS text" lines the UI and prompts can read. */
export function normalizeTranscriptText(raw: string): string {
  const text = raw.replace(/\r/g, '').trim();
  if (!/WEBVTT|-->/.test(text)) return text;
  const lines = text.split('\n');
  const out: string[] = [];
  let currentTs: string | null = null;
  for (const line of lines) {
    const l = line.trim();
    if (!l || /^WEBVTT/i.test(l) || /^\d+$/.test(l)) continue;
    const m = l.match(/^(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})\s*-->/);
    if (m) {
      const totalSec = (m[1] ? parseInt(m[1], 10) * 3600 : 0) + parseInt(m[2]!, 10) * 60 + parseInt(m[3]!, 10);
      currentTs = secondsLabel(totalSec);
      continue;
    }
    if (currentTs) {
      out.push(`${currentTs} ${l.replace(/<[^>]+>/g, '').trim()}`);
      currentTs = null;
    } else {
      out.push(l);
    }
  }
  return out.join('\n').trim();
}

/** Fetch a video transcript where the provider supports it. Returns null quietly otherwise. */
export async function fetchTranscript(cfg: RuntimeConfig, apiKey: string, ad: Ad): Promise<string | null> {
  try {
    if (ad.platform === 'meta' && ad.media_type === 'video') {
      const res = await scGet<Json>(cfg, apiKey, '/v1/facebook/adLibrary/ad/transcript', { id: ad.external_id });
      if (res.ok) {
        const t = firstString(res.data?.data?.transcript, res.data?.transcript);
        if (t && t.length > 20) return normalizeTranscriptText(t);
      }
    }
    // TikTok transcript needs a real TikTok video URL — the Ads Library CDN URL is not accepted.
    if (ad.platform === 'tiktok' && ad.media_url && /(tiktok\.com\/@|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(ad.media_url)) {
      const res = await scGet<Json>(cfg, apiKey, '/v1/tiktok/video/transcript', { url: ad.media_url });
      if (res.ok) {
        const t = firstString(res.data?.transcript, res.data?.data?.transcript);
        if (t && t.length > 20) return normalizeTranscriptText(t);
      }
    }
    if (ad.platform === 'google' && ad.media_url && /youtube\.com|youtu\.be/i.test(ad.media_url)) {
      const res = await scGet<Json>(cfg, apiKey, '/v1/youtube/video/transcript', { url: ad.media_url });
      if (res.ok) {
        // YouTube returns `transcript` as [{ text, startMs, endMs, startTimeText }] plus `transcript_only_text`.
        const plain = firstString(res.data?.transcript_only_text);
        if (plain && plain.length > 20) return plain;
        const segs: Json[] = Array.isArray(res.data?.transcript) ? res.data!.transcript : [];
        const lines = segs
          .map((seg) => {
            const txt = s(seg.text);
            if (!txt) return '';
            const ts = s(seg.startTimeText) || (typeof seg.startMs === 'number' ? secondsLabel(seg.startMs / 1000) : '');
            return ts ? `${ts} ${txt}` : txt;
          })
          .filter(Boolean);
        if (lines.length) return lines.join('\n');
      }
    }
  } catch {
    /* transcripts are best-effort */
  }
  return null;
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* Outbound page fetches (landing pages, homepages): SSRF guard        */
/* ------------------------------------------------------------------ */

const MAX_PAGE_BYTES = 1536 * 1024;
const MAX_REDIRECTS = 3;

/** Local/internal names and public wildcard-DNS services that resolve to any IP you put in the name. */
const BLOCKED_HOST_SUFFIXES = [
  'localhost',
  'localdomain',
  'local',
  'internal',
  'lan',
  'home.arpa',
  'nip.io',
  'sslip.io',
  'xip.io',
  'nip.direct',
  'localtest.me',
  'lvh.me',
  'vcap.me',
  'traefik.me',
  '1u.ms',
  'rbndr.us',
];

function isBlockedIpv4(a: number, b: number): boolean {
  return (
    a === 0 || // "this" network
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local (incl. cloud metadata 169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || // IETF protocol assignments / TEST-NET-1
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || // TEST-NET-2
    (a === 203 && b === 0) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

/**
 * True when `raw` is an http(s) URL we're willing to fetch server-side: default ports only, no credentials,
 * no localhost / internal names / wildcard-DNS rebinding hosts, no private, loopback or link-local IPv4
 * literals, and no IPv6 literals at all (ad landing pages never use them, and v4-mapped/NAT64 forms are a
 * classic bypass). DNS can't be resolved from a Worker, so names that later resolve to private IPs are
 * mitigated by the blocklist plus Cloudflare's own egress, not by this check.
 */
export function isSafePublicUrl(raw: string | URL): boolean {
  let u: URL;
  try {
    u = typeof raw === 'string' ? new URL(raw) : raw;
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  // Default ports are dropped by URL parsing, so any port left is non-default (incl. http://host:443).
  if (u.port) return false;
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || host.startsWith('[') || host.includes(':')) return false; // IPv6 literal
  if (!host.includes('.')) return false; // single-label names (localhost, intranet hosts, bare integers)
  if (BLOCKED_HOST_SUFFIXES.some((sfx) => host === sfx || host.endsWith(`.${sfx}`))) return false;
  const labels = host.split('.');
  const last = labels[labels.length - 1]!;
  // WHATWG URL parsing already turns 2130706433 / 0x7f.1 / 127.1 into dotted quads; treat anything else that
  // still ends in a numeric/hex label as a malformed IP literal.
  if (/^(0x[0-9a-f]*|\d+)$/i.test(last)) {
    if (labels.length !== 4 || !labels.every((l) => /^\d{1,3}$/.test(l))) return false;
    const [a, b] = labels.map(Number) as [number, number, number, number];
    if (labels.some((l) => Number(l) > 255)) return false;
    if (isBlockedIpv4(a, b)) return false;
  }
  return true;
}

/** Read at most `limit` bytes of a response body as UTF-8, cancelling the rest of the stream. */
async function readCapped(res: Response, limit: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      const take = Math.min(value.byteLength, limit - total);
      chunks.push(take === value.byteLength ? value : value.subarray(0, take));
      total += take;
    }
  } finally {
    // Stop downloading whatever is left (no-op when the stream already ended).
    reader.cancel().catch(() => {});
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8').decode(buf);
}

/**
 * Fetch a public web page and return readable text (truncated). Never throws.
 * Redirects are followed manually (max 3) and every hop is re-checked with `isSafePublicUrl`; the body is
 * streamed and capped at 512 KB; `timeoutMs` bounds the whole chain including the body read.
 */
export async function fetchPageText(url: string, timeoutMs = 6000, maxRedirects = MAX_REDIRECTS): Promise<string | null> {
  const signal = AbortSignal.timeout(timeoutMs);
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    return null;
  }
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      if (!isSafePublicUrl(current)) {
        console.warn('[xrayads] page fetch blocked (unsafe URL)', current.hostname);
        return null;
      }
      const res = await fetch(current.toString(), {
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; XrayAdsBot/1.0; +https://github.com/fardeenxyz/xrayads)',
          accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'manual',
        signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        res.body?.cancel().catch(() => {});
        if (!location) {
          console.warn('[xrayads] page fetch: redirect without location', current.hostname, res.status);
          return null;
        }
        try {
          current = new URL(location, current);
        } catch {
          return null;
        }
        continue;
      }
      if (!res.ok) {
        console.warn('[xrayads] page fetch failed', current.hostname, 'HTTP', res.status);
        res.body?.cancel().catch(() => {});
        return null;
      }
      const type = res.headers.get('content-type') ?? '';
      if (type && !/text\/html|text\/plain|application\/xhtml/i.test(type)) {
        console.warn('[xrayads] page fetch: not HTML', current.hostname, type.slice(0, 40));
        res.body?.cancel().catch(() => {});
        return null;
      }
      const text = htmlToText(await readCapped(res, MAX_PAGE_BYTES));
      if (text.length <= 60) {
        console.warn('[xrayads] page fetch: almost no text', current.hostname, text.length);
        return null;
      }
      return text.slice(0, 8000);
    }
    console.warn('[xrayads] page fetch: too many redirects', current.hostname);
    return null; // too many redirects
  } catch (err) {
    console.warn('[xrayads] page fetch error', current.hostname, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    return null;
  }
}

/**
 * Fetch a homepage and return readable text (truncated). Never throws.
 * `maxRequests` caps the outbound requests: with the default 3, apex gets one redirect hop (2 requests) and www
 * gets one direct attempt (1 request) — never more than 3 in total.
 */
export async function fetchHomepageText(domain: string, maxRequests = 3): Promise<string | null> {
  if (maxRequests <= 0) return null;
  const apexRedirects = Math.max(0, Math.min(1, maxRequests - 2));
  const apex = await fetchPageText(`https://${domain}`, 9000, apexRedirects);
  if (apex) return apex;
  const left = maxRequests - (1 + apexRedirects);
  if (left <= 0) return null;
  return fetchPageText(`https://www.${domain}`, 9000, Math.max(0, Math.min(1, left - 1)));
}

/* ------------------------------------------------------------------ */
/* Discovery: category keyword search across the ad libraries          */
/* ------------------------------------------------------------------ */

/** Hosts that are never an advertiser's own site: social platforms, link-in-bio pages, URL shorteners, ad clickers. */
const NON_FIRST_PARTY_HOSTS = [
  'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'linkedin.com', 'tiktok.com', 'youtube.com', 'youtu.be',
  'twitter.com', 'x.com', 'pinterest.com', 'snapchat.com', 'threads.net', 'reddit.com', 'whatsapp.com', 'wa.me',
  'linktr.ee', 'linktree.com', 'beacons.ai', 'bio.link', 'stan.store', 'linkin.bio', 'komi.io', 'pillar.io', 'linkbio.co',
  'linkme.co', 'carrd.co', 'solo.to', 'tap.bio', 'msha.ke', 'lnk.to', 'lnk.bio', 'shor.by', 'allmylinks.com',
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'buff.ly', 'cutt.ly', 'rb.gy', 'shorturl.at', 's.id',
  'google.com', 'googleadservices.com', 'doubleclick.net', 'amzn.to', 'amazon.com', 'eventbrite.com', 'calendly.com',
  // Advertiser platforms / funnel builders: the page is the platform's, not the advertiser's own site.
  'leadconnectorhq.com', 'gohighlevel.com', 'msgsndr.com', 'hubspotlinks.com', 'hubspotpagebuilder.com', 'hs-sites.com',
  'mailchi.mp', 'clickfunnels.com', 'myclickfunnels.com', 'kartra.com', 'systeme.io', 'samcart.com', 'gumroad.com',
  'teachable.com', 'thinkific.com', 'wixsite.com', 'squarespace.com', 'weebly.com', 'godaddysites.com', 'business.site',
  'ampd.to', 'zpr.io', 'lnkfi.re', 'tiny.cc', 'is.gd', 'v.gd', 't.ly', 'rebrand.ly', 'bl.ink', 'smarturl.it', 'hyperurl.co',
  'urlgeni.us', 'bit.do', 'short.io', 'qrco.de', 'bio.site', 'snipfeed.co',
  // App stores and app deep-link redirectors: neutral, not the advertiser's own site.
  'apps.apple.com', 'itunes.apple.com', 'testflight.apple.com', 'play.google.com', 'onelink.me', 'app.link',
  'adj.st', 'go.link', 'smart.link', 'page.link', 'sng.link', 'app.adjust.com', 'appsflyer.com',
];

/**
 * Registrable domain from the Public Suffix List (private suffixes included, so a hosted shop like
 * alpha.myshopify.com stays distinct from beta.myshopify.com). ccTLD second levels (.co.uk, .com.pl) are
 * handled by the list; IP literals return null. Returns null for anything that is not a public hostname.
 */
export function registrableDomain(host: string): string | null {
  const clean = host.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!clean || /^[\d.]+$/.test(clean) || clean.includes(':')) return null; // IPv4 / IPv6 literals
  return getDomain(clean, { allowPrivateDomains: true }) ?? null;
}

/** The advertiser's own domain from a landing URL, or null for social/tracker/link-in-bio hosts. */
export function firstPartyDomain(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
  } catch {
    return null;
  }
  if (!host.includes('.')) return null;
  if (NON_FIRST_PARTY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  // The advertiser's registrable domain (subdomains like landing./go./shop. fold into one identity).
  return registrableDomain(host);
}

/** First URL in priority order whose host is an advertiser's own site (skips shorteners / link pages). */
function firstPartyDomainOf(urls: (string | null | undefined)[]): string | null {
  for (const u of urls) {
    const d = firstPartyDomain(u);
    if (d) return d;
  }
  return null;
}

/** One active ad observed in a Meta Ad Library keyword search (compact — enough to score and explain an advertiser). */
export interface MetaSearchAd {
  ad_id: string;
  page_id: string;
  page_name: string;
  started_at: string | null;
  is_active: boolean;
  /** Advantage+/duplicate creative group id when the response carries one (ad id fallback when counting). */
  collation_id: string | null;
  domain: string | null;
  headline: string | null;
  copy: string;
  ad_library_url: string | null;
}

export interface MetaSearchResult {
  ok: boolean;
  status: number;
  ads: MetaSearchAd[];
  error?: string;
}

/**
 * Meta Ad Library keyword search: `GET /v1/facebook/adLibrary/search/ads` (one page = 1 credit).
 * Sorted by most recent (`relevancy_monthly_grouped`) so new entrants surface, not just incumbents with the most
 * impressions. `exact` uses keyword_exact_phrase; false uses keyword_unordered (the broaden pass).
 */
export async function searchMetaAdLibrary(
  cfg: RuntimeConfig,
  apiKey: string,
  args: { query: string; country: string; exact: boolean; language?: string; sort?: 'recent' | 'impressions' },
): Promise<MetaSearchResult> {
  const res = await scGet<Json>(cfg, apiKey, '/v1/facebook/adLibrary/search/ads', {
    query: args.query,
    status: 'ACTIVE',
    country: args.country && args.country !== 'ALL' ? args.country : 'ALL',
    sort_by: args.sort === 'impressions' ? 'total_impressions' : 'relevancy_monthly_grouped',
    search_type: args.exact ? 'keyword_exact_phrase' : 'keyword_unordered',
    language: args.language,
  });
  if (!res.ok) return { ok: false, status: res.status, ads: [], error: res.error };
  // Documented envelope: { success, searchResults: [...], searchResultsCount, cursor }. `results`/`ads` kept as fallbacks.
  const d = res.data as Json | undefined;
  const results: Json[] | null = Array.isArray(d?.searchResults) ? d!.searchResults : Array.isArray(d?.results) ? d!.results : Array.isArray(d?.ads) ? d!.ads : null;
  if (!results) {
    logUpstreamFailure('/v1/facebook/adLibrary/search/ads', res.status, `unexpected response shape: ${Object.keys(d ?? {}).slice(0, 8).join(',')}`);
    return { ok: false, status: res.status, ads: [], error: 'unexpected response shape' };
  }
  const ads: MetaSearchAd[] = [];
  for (const r of results) {
    if (!r || typeof r !== 'object') continue;
    const ad_id = s(r.ad_archive_id) || s(r.id);
    if (!ad_id) continue;
    const snap: Json = r.snapshot && typeof r.snapshot === 'object' ? r.snapshot : {};
    const body = s(snap.body?.text) || (Array.isArray(snap.extra_texts) ? snap.extra_texts.filter(Boolean).join('\n') : '');
    const extraLinks: string[] = Array.isArray(snap.extra_links) ? snap.extra_links : [];
    const cards: Json[] = Array.isArray(snap.cards) ? snap.cards : [];
    // `caption` is the display link (often a bare host like "example.com") — normalise it to a URL.
    const caption = s(snap.caption);
    const captionUrl = caption && !/^https?:\/\//i.test(caption) && /^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(caption) ? `https://${caption.split(/[\s/]/)[0]}` : caption;
    // Priority order; a shortener/link-page host is skipped so the caption's own domain still counts.
    const domain = firstPartyDomainOf([snap.link_url, captionUrl, ...extraLinks, ...cards.map((c) => c?.link_url)]);
    const ended = toIso(r.end_date) ?? toIso(r.end_date_string);
    ads.push({
      ad_id,
      page_id: s(r.page_id) || s(snap.page_id),
      page_name: s(snap.page_name) || s(r.page_name),
      started_at: toIso(r.start_date) ?? toIso(r.start_date_string),
      is_active: r.is_active === true || (r.is_active === undefined && !ended),
      collation_id: firstString(r.collation_id, r.collationId, r.collation?.id),
      domain,
      headline: firstString(snap.title),
      copy: body,
      ad_library_url: firstString(r.url, `https://www.facebook.com/ads/library/?id=${ad_id}`),
    });
  }
  return { ok: true, status: res.status, ads };
}

/** One ad observed in a LinkedIn Ad Library keyword search. */
export interface LinkedinSearchAd {
  ad_id: string;
  advertiser: string;
  started_at: string | null;
  ended_at: string | null;
  /** False when the ad has a known end date in the past (LinkedIn returns historical ads too). */
  is_active: boolean;
  headline: string | null;
  copy: string;
  domain: string | null;
  ad_library_url: string | null;
}

export interface LinkedinSearchResult {
  ok: boolean;
  status: number;
  ads: LinkedinSearchAd[];
  error?: string;
}

/** Activity from an explicit boolean flag when upstream sends one, else from the end date (no end date = running). */
function linkedinActive(r: Json, ended: string | null, nowMs: number): boolean {
  for (const key of ['isActive', 'is_active', 'active'] as const) {
    if (typeof r[key] === 'boolean') return r[key] as boolean;
  }
  return ended ? Date.parse(ended) > nowMs : true;
}

/** LinkedIn Ad Library keyword search: `GET /v1/linkedin/ads/search` (last 90 days; dates must be a past range). */
export async function searchLinkedinAdLibrary(
  cfg: RuntimeConfig,
  apiKey: string,
  args: { keyword: string; country: string; sinceDays?: number },
): Promise<LinkedinSearchResult> {
  const now = Date.now();
  const ymd = (msAgo: number): string => new Date(now - msAgo).toISOString().slice(0, 10);
  const res = await scGet<Json>(cfg, apiKey, '/v1/linkedin/ads/search', {
    keyword: args.keyword,
    countries: args.country && args.country !== 'ALL' ? args.country : undefined,
    startDate: ymd((args.sinceDays ?? 90) * 86_400_000),
    endDate: ymd(86_400_000), // yesterday
  });
  if (!res.ok) return { ok: false, status: res.status, ads: [], error: res.error };
  const d = res.data as Json | undefined;
  const items: Json[] | null = Array.isArray(d?.ads) ? d!.ads : Array.isArray(d?.results) ? d!.results : null;
  if (!items) {
    logUpstreamFailure('/v1/linkedin/ads/search', res.status, `unexpected response shape: ${Object.keys(d ?? {}).slice(0, 8).join(',')}`);
    return { ok: false, status: res.status, ads: [], error: 'unexpected response shape' };
  }
  const ads: LinkedinSearchAd[] = [];
  for (const r of items) {
    if (!r || typeof r !== 'object') continue;
    const ad_id = s(r.id) || s(r.adId);
    if (!ad_id) continue;
    const ended = toIso(r.endDate) ?? toIso(r.end_date);
    ads.push({
      ad_id,
      advertiser: firstString(r.advertiser, r.poster, r.promotedBy) ?? '',
      started_at: toIso(r.startDate) ?? toIso(r.start_date),
      ended_at: ended,
      is_active: linkedinActive(r, ended, now),
      headline: firstString(r.headline, r.title),
      copy: s(r.description) || s(r.text) || '',
      domain: firstPartyDomainOf([r.destinationUrl, r.landingPage, r.landing_page]),
      ad_library_url: firstString(r.url, `https://www.linkedin.com/ad-library/detail/${ad_id}`),
    });
  }
  return { ok: true, status: res.status, ads };
}

/** Normalize a landing URL to scheme+host+path for de-duplicating landing-page fetches. */
export function landingKey(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/$/, '')}`.toLowerCase();
  } catch {
    return null;
  }
}

export { isInternalAdLink };
