import type { Ad, AdAnalysis, BrandInfo, MediaType, Platform, BrandProfiles } from '../../shared/types';
import { cleanHook, computeDaysRunning, DAY_MS, NEW_AD_DAYS } from '../../shared/format';
import type { AdWithAnalysis, IndexSearchHit, IndexSearchMatch, IndexSearchSort, IndexStats } from '../../shared/types';
import { buildFtsMatch, looseTerms, termTokens, type SearchTerm } from './fts';

interface AdRow {
  id: string;
  external_id: string | null;
  brand_id: string;
  platform: string;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
  copy: string | null;
  headline: string | null;
  cta: string | null;
  landing_url: string | null;
  media_type: string | null;
  format_detail: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  transcript: string | null;
  ad_library_url: string | null;
  analysis_json: string | null;
  analysis_latency_ms: number | null;
}

export interface BrandRow {
  id: string;
  query: string;
  domain: string | null;
  display_name: string | null;
  last_fetched_at: string | null;
  tracked: number;
  profiles_json: string | null;
  /** When the tracked refresh last checked this brand (0009); absent on rows read without it. */
  last_refreshed_at?: string | null;
}

/** An ad as stored in D1, with its saved AI breakdown (if any). */
export type StoredAd = Ad & { analysis: AdAnalysis | null; analysis_latency_ms: number | null };

export function rowToAd(row: AdRow, nowIso: string): Ad {
  const base: Ad = {
    id: row.id,
    external_id: row.external_id ?? row.id.split(':').slice(1).join(':'),
    brand_id: row.brand_id,
    platform: row.platform as Platform,
    status: row.status === 'stopped' ? 'stopped' : 'active',
    started_at: row.started_at,
    ended_at: row.ended_at,
    days_running: null,
    copy: row.copy ?? '',
    // Older rows stored the advertiser name as a Google ad's headline (the list endpoint has none). A Google ad
    // without copy was never enriched, so its "headline" is that name — drop it.
    headline: row.platform === 'google' && !row.copy ? null : row.headline,
    cta: row.cta,
    landing_url: row.landing_url,
    media_type: (row.media_type as MediaType) ?? 'unknown',
    media_url: row.media_url,
    thumbnail_url: row.thumbnail_url,
    transcript: row.transcript,
    ad_library_url: row.ad_library_url,
    format_detail: row.format_detail,
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
  };
  base.days_running = computeDaysRunning(base, nowIso);
  return base;
}

export async function upsertBrand(db: D1Database, brand: BrandInfo): Promise<void> {
  await db
    .prepare(
      `INSERT INTO brands (id, query, domain, display_name)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET query = excluded.query, domain = excluded.domain, display_name = excluded.display_name`,
    )
    .bind(brand.id, brand.query, brand.domain, brand.display_name)
    .run();
}

export async function getBrand(db: D1Database, id: string): Promise<BrandRow | null> {
  return db.prepare(`SELECT id, query, domain, display_name, last_fetched_at, tracked, profiles_json FROM brands WHERE id = ?`).bind(id).first<BrandRow>();
}

/** Profiles saved for a brand (from the profile picker); null when none were picked. */
export async function getBrandProfiles(db: D1Database, id: string): Promise<BrandProfiles | null> {
  try {
    const row = await db.prepare('SELECT profiles_json FROM brands WHERE id = ?').bind(id).first<{ profiles_json: string | null }>();
    if (!row?.profiles_json) return null;
    const parsed = JSON.parse(row.profiles_json) as BrandProfiles;
    const picked = Object.fromEntries(Object.entries(parsed ?? {}).filter(([, p]) => p && typeof p.id === 'string' && typeof p.name === 'string')) as BrandProfiles;
    return Object.keys(picked).length > 0 ? picked : null;
  } catch {
    return null;
  }
}

/** Save (or clear, with null) a brand's picked profiles. */
export async function putBrandProfiles(db: D1Database, id: string, profiles: BrandProfiles | null): Promise<void> {
  const value = profiles && Object.keys(profiles).length > 0 ? JSON.stringify(profiles) : null;
  await db.prepare('UPDATE brands SET profiles_json = ? WHERE id = ?').bind(value, id).run();
}

export async function touchBrandFetched(db: D1Database, id: string, iso: string): Promise<void> {
  await db.prepare(`UPDATE brands SET last_fetched_at = ? WHERE id = ?`).bind(iso, id).run();
}

export async function getBrandAds(db: D1Database, brandId: string, nowIso: string): Promise<StoredAd[]> {
  const { results } = await db
    .prepare(`SELECT * FROM ads WHERE brand_id = ? ORDER BY last_seen_at DESC`)
    .bind(brandId)
    .all<AdRow>();
  return (results ?? []).map((row) => {
    let analysis: AdAnalysis | null = null;
    if (row.analysis_json) {
      try {
        analysis = JSON.parse(row.analysis_json) as AdAnalysis;
        // Breakdowns saved before hooks were normalized can carry wrapping quotes or "Not stated".
        if (analysis && typeof analysis === 'object') analysis = { ...analysis, hook: cleanHook(analysis.hook) };
      } catch {
        analysis = null;
      }
    }
    return { ...rowToAd(row, nowIso), analysis, analysis_latency_ms: row.analysis_latency_ms };
  });
}

/** Upsert ads (keyed per brand) in chunks. Never overwrites an existing analysis or transcript with null. */
export async function saveAds(db: D1Database, brandId: string, ads: Ad[], nowIso: string): Promise<void> {
  const chunkSize = 40;
  for (let i = 0; i < ads.length; i += chunkSize) {
    const chunk = ads.slice(i, i + chunkSize);
    const stmts = chunk.map((ad) =>
      db
        .prepare(
          `INSERT INTO ads (id, external_id, brand_id, platform, status, started_at, ended_at, first_seen_at, last_seen_at,
                            copy, headline, cta, landing_url, media_type, format_detail, media_url, thumbnail_url, transcript, ad_library_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(brand_id, id) DO UPDATE SET
             status = excluded.status,
             started_at = COALESCE(excluded.started_at, ads.started_at),
             ended_at = excluded.ended_at,
             last_seen_at = excluded.last_seen_at,
             copy = CASE WHEN excluded.copy != '' THEN excluded.copy ELSE ads.copy END,
             headline = COALESCE(excluded.headline, ads.headline),
             cta = COALESCE(excluded.cta, ads.cta),
             landing_url = COALESCE(excluded.landing_url, ads.landing_url),
             media_type = excluded.media_type,
             format_detail = COALESCE(excluded.format_detail, ads.format_detail),
             media_url = COALESCE(excluded.media_url, ads.media_url),
             -- Meta has no detail enrichment, so its fetch is authoritative (older rows held the page's profile picture).
             thumbnail_url = CASE WHEN excluded.platform = 'meta' THEN excluded.thumbnail_url ELSE COALESCE(excluded.thumbnail_url, ads.thumbnail_url) END,
             transcript = COALESCE(excluded.transcript, ads.transcript),
             ad_library_url = COALESCE(excluded.ad_library_url, ads.ad_library_url)`,
        )
        .bind(
          ad.id,
          ad.external_id,
          brandId,
          ad.platform,
          ad.status,
          ad.started_at,
          ad.ended_at,
          nowIso,
          nowIso,
          ad.copy ?? '',
          ad.headline,
          ad.cta,
          ad.landing_url,
          ad.media_type,
          ad.format_detail,
          ad.media_url,
          ad.thumbnail_url,
          ad.transcript,
          ad.ad_library_url,
        ),
    );
    await db.batch(stmts);
  }
}

/**
 * Persist fields filled in by enrichment (detail pages, transcripts) without touching status or
 * last_seen_at — the ad may come from saved results rather than this run's fetch.
 */
export async function saveAdDetails(db: D1Database, brandId: string, ads: Ad[]): Promise<void> {
  for (let i = 0; i < ads.length; i += 40) {
    const stmts = ads.slice(i, i + 40).map((ad) =>
      db
        .prepare(
          `UPDATE ads SET
             copy = CASE WHEN ? != '' THEN ? ELSE copy END,
             headline = COALESCE(?, headline),
             landing_url = COALESCE(?, landing_url),
             format_detail = COALESCE(?, format_detail),
             media_url = COALESCE(?, media_url),
             thumbnail_url = COALESCE(?, thumbnail_url),
             transcript = COALESCE(?, transcript)
           WHERE brand_id = ? AND id = ?`,
        )
        .bind(ad.copy ?? '', ad.copy ?? '', ad.headline, ad.landing_url, ad.format_detail, ad.media_url, ad.thumbnail_url, ad.transcript, brandId, ad.id),
    );
    if (stmts.length) await db.batch(stmts);
  }
}

/**
 * Mark ads stopped that a successful fetch of one platform no longer returns.
 * Only call this for a platform that came back ok/empty in this run with a complete (untruncated) list.
 * `onlyIds` narrows the candidates: for a single-country fetch pass the ids the previous fetch of that same
 * country returned — missing from one market's list doesn't prove the ad stopped everywhere.
 */
export async function markMissingStopped(
  db: D1Database,
  brandId: string,
  platform: Platform,
  seenIds: string[],
  nowIso: string,
  onlyIds?: string[],
): Promise<string[]> {
  const seen = new Set(seenIds);
  const only = onlyIds ? new Set(onlyIds) : null;
  const { results } = await db
    .prepare(`SELECT id FROM ads WHERE brand_id = ? AND platform = ? AND status = 'active'`)
    .bind(brandId, platform)
    .all<{ id: string }>();
  const missing = (results ?? []).map((r) => r.id).filter((id) => !seen.has(id) && (!only || only.has(id)));
  for (let i = 0; i < missing.length; i += 40) {
    const chunk = missing.slice(i, i + 40);
    const stmts = chunk.map((id) =>
      db.prepare(`UPDATE ads SET status = 'stopped', ended_at = COALESCE(ended_at, ?) WHERE brand_id = ? AND id = ?`).bind(nowIso, brandId, id),
    );
    await db.batch(stmts);
  }
  return missing;
}

export async function saveAdTranscript(db: D1Database, brandId: string, adId: string, transcript: string): Promise<void> {
  await db.prepare(`UPDATE ads SET transcript = ? WHERE brand_id = ? AND id = ?`).bind(transcript, brandId, adId).run();
}

export async function saveAdAnalysis(db: D1Database, brandId: string, adId: string, analysis: AdAnalysis, latencyMs: number): Promise<void> {
  await db
    .prepare(`UPDATE ads SET analysis_json = ?, analysis_latency_ms = ? WHERE brand_id = ? AND id = ?`)
    .bind(JSON.stringify(analysis), Math.round(latencyMs), brandId, adId)
    .run();
}

/* ------------------------------------------------------------------ */
/* Per platform + country fetch scopes (the 24h cache unit)            */
/* ------------------------------------------------------------------ */

export interface FetchScopeRow {
  brand_id: string;
  platform: Platform;
  country: string;
  fetched_at: string;
  status: 'ok' | 'empty';
  message: string | null;
  region_unfiltered: number;
  ad_ids_json: string;
  ad_limit: number | null;
  /** Meta only: the Page id this scope was fetched for (null = fetched by company name). */
  meta_page_id: string | null;
  /** The identity it was fetched for: a picked profile ("google:AR…") or "auto"; null on rows from before 0006. */
  identity: string | null;
}

export async function getFetchScopes(db: D1Database, brandId: string, country: string): Promise<FetchScopeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT brand_id, platform, country, fetched_at, status, message, region_unfiltered, ad_ids_json, ad_limit, meta_page_id, identity
       FROM fetch_scopes WHERE brand_id = ? AND country = ?`,
    )
    .bind(brandId, country)
    .all<FetchScopeRow>();
  return results ?? [];
}

export async function putFetchScope(db: D1Database, row: FetchScopeRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO fetch_scopes (brand_id, platform, country, fetched_at, status, message, region_unfiltered, ad_ids_json, ad_limit, meta_page_id, identity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(brand_id, platform, country) DO UPDATE SET
         fetched_at = excluded.fetched_at, status = excluded.status, message = excluded.message,
         region_unfiltered = excluded.region_unfiltered, ad_ids_json = excluded.ad_ids_json, ad_limit = excluded.ad_limit,
         meta_page_id = excluded.meta_page_id, identity = excluded.identity`,
    )
    .bind(row.brand_id, row.platform, row.country, row.fetched_at, row.status, row.message, row.region_unfiltered, row.ad_ids_json, row.ad_limit, row.meta_page_id, row.identity)
    .run();
}

/* ------------------------------------------------------------------ */
/* Snapshots (diff_brand_ads)                                          */
/* ------------------------------------------------------------------ */

export interface SnapshotRow {
  id: number;
  fetched_at: string;
  ad_ids_json: string;
  country: string;
}

export async function createSnapshot(db: D1Database, brandId: string, iso: string, adIds: string[], country = 'ALL'): Promise<void> {
  await db
    .prepare(`INSERT INTO snapshots (brand_id, fetched_at, ad_ids_json, country) VALUES (?, ?, ?, ?)`)
    .bind(brandId, iso, JSON.stringify(adIds), country)
    .run();
  // Keep the last 12 snapshots per brand and country.
  await db
    .prepare(
      `DELETE FROM snapshots WHERE brand_id = ? AND country = ? AND id NOT IN (
         SELECT id FROM snapshots WHERE brand_id = ? AND country = ? ORDER BY fetched_at DESC, id DESC LIMIT 12)`,
    )
    .bind(brandId, country, brandId, country)
    .run();
}

/** Latest snapshots for a brand, newest first. Pass `country` to stay within one country's history. */
export async function getSnapshots(db: D1Database, brandId: string, limit = 2, country?: string): Promise<SnapshotRow[]> {
  const stmt = country
    ? db
        .prepare(`SELECT id, fetched_at, ad_ids_json, country FROM snapshots WHERE brand_id = ? AND country = ? ORDER BY fetched_at DESC, id DESC LIMIT ?`)
        .bind(brandId, country, limit)
    : db.prepare(`SELECT id, fetched_at, ad_ids_json, country FROM snapshots WHERE brand_id = ? ORDER BY fetched_at DESC, id DESC LIMIT ?`).bind(brandId, limit);
  const { results } = await stmt.all<SnapshotRow>();
  return results ?? [];
}

/* ------------------------------------------------------------------ */
/* Analysis cache                                                      */
/* ------------------------------------------------------------------ */

export async function getAnalysisCache<T>(db: D1Database, cacheKey: string): Promise<{ result: T; latency_ms: number | null; created_at: string } | null> {
  const row = await db
    .prepare(`SELECT result_json, latency_ms, created_at FROM analyses WHERE cache_key = ?`)
    .bind(cacheKey)
    .first<{ result_json: string; latency_ms: number | null; created_at: string }>();
  if (!row) return null;
  try {
    return { result: JSON.parse(row.result_json) as T, latency_ms: row.latency_ms, created_at: row.created_at };
  } catch {
    return null;
  }
}

export async function putAnalysisCache(db: D1Database, cacheKey: string, latencyMs: number | null, result: unknown, markdown: string | null, createdAt: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO analyses (cache_key, created_at, latency_ms, result_json, markdown) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET created_at = excluded.created_at, latency_ms = excluded.latency_ms, result_json = excluded.result_json, markdown = excluded.markdown`,
    )
    .bind(cacheKey, createdAt, latencyMs == null ? null : Math.round(latencyMs), JSON.stringify(result), markdown)
    .run();
}


/* ------------------------------------------------------------------ */
/* Tracking: track a brand → see what's new (0009)                     */
/* ------------------------------------------------------------------ */

/** At most this many brands can be tracked at once: each one is re-fetched by the Cron refresh. */
export const TRACKED_BRANDS_LIMIT = 10;

/**
 * An ad that is new to the index: first seen at or after `since`, later than the brand's first fetch (those ads are
 * the baseline, so a brand's first audit isn't "all new"), and not known to have launched long before the window (an
 * old ad that only surfaced now, e.g. on a platform fetched for the first time, isn't new creative).
 * `since` and `launchedAfter` are the SQL placeholders to read those two values from.
 */
function newAdSql(since = '?', launchedAfter = '?'): string {
  return `a.first_seen_at >= ${since}
  AND a.first_seen_at > (SELECT MIN(b.first_seen_at) FROM ads b WHERE b.brand_id = a.brand_id)
  AND (a.started_at IS NULL OR a.started_at >= ${launchedAfter})`;
}

/** The "new" window for `days`: first seen since then, and (when the start date is known) launched within max(days, NEW_AD_DAYS). */
export function newAdWindow(days: number, nowMs: number): { since: string; launchedAfter: string } {
  return {
    since: new Date(nowMs - days * DAY_MS).toISOString(),
    launchedAfter: new Date(nowMs - Math.max(days, NEW_AD_DAYS) * DAY_MS).toISOString(),
  };
}

export interface BrandListRow {
  id: string;
  query: string;
  domain: string | null;
  display_name: string | null;
  last_fetched_at: string | null;
  last_refreshed_at: string | null;
  tracked: boolean;
  /** Ads new to the index in the last 7 days (see newAdSql). */
  new_ads_7d: number;
  /** Ads currently running (status = active). */
  active_ads: number;
  profiles: BrandProfiles | null;
}

/** Brands for the Brands page: tracked ones first, then the most recently fetched. */
export async function listRecentBrands(db: D1Database, limit = 12, nowMs = Date.now()): Promise<BrandListRow[]> {
  const w = newAdWindow(7, nowMs);
  const { results } = await db
    .prepare(
      `SELECT br.id, br.query, br.domain, br.display_name, br.last_fetched_at, br.last_refreshed_at, br.tracked, br.profiles_json,
              (SELECT COUNT(*) FROM ads a WHERE a.brand_id = br.id AND ${newAdSql()}) AS new_ads_7d,
              (SELECT COUNT(*) FROM ads a WHERE a.brand_id = br.id AND a.status = 'active') AS active_ads
       FROM brands br
       WHERE (br.last_fetched_at IS NOT NULL OR br.tracked = 1)
         AND (br.tracked = 1 OR EXISTS (SELECT 1 FROM ads a WHERE a.brand_id = br.id AND a.status = 'active'))
       ORDER BY br.tracked DESC, br.last_fetched_at DESC
       LIMIT ?`,
    )
    .bind(w.since, w.launchedAfter, limit)
    .all<BrandRow & { last_refreshed_at: string | null; new_ads_7d: number; active_ads: number }>();
  return (results ?? []).map((r) => ({
    id: r.id,
    query: r.query,
    domain: r.domain,
    display_name: r.display_name,
    last_fetched_at: r.last_fetched_at,
    last_refreshed_at: r.last_refreshed_at ?? null,
    tracked: r.tracked === 1,
    new_ads_7d: Number(r.new_ads_7d) || 0,
    active_ads: Number(r.active_ads) || 0,
    profiles: (() => {
      try {
        return r.profiles_json ? (JSON.parse(r.profiles_json) as BrandProfiles) : null;
      } catch {
        return null;
      }
    })(),
  }));
}

/** Tracked brands, least recently refreshed first (never-refreshed ones lead), so a capped cron run rotates through all. */
export async function getTrackedBrands(db: D1Database, limit = TRACKED_BRANDS_LIMIT): Promise<BrandRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, query, domain, display_name, last_fetched_at, last_refreshed_at, tracked, profiles_json
       FROM brands WHERE tracked = 1 ORDER BY last_refreshed_at ASC, id ASC LIMIT ?`,
    )
    .bind(Math.max(0, Math.floor(limit)))
    .all<BrandRow>();
  return results ?? [];
}

export async function countTrackedBrands(db: D1Database): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM brands WHERE tracked = 1`).first<{ n: number }>();
  return Number(row?.n) || 0;
}

export type SetTrackedOutcome =
  | { ok: true; tracked: boolean; tracked_count: number }
  | { ok: false; reason: 'not_found' | 'not_fetched' | 'limit'; tracked_count: number };

/**
 * Track (or untrack) a brand that has been fetched at least once. Tracking is capped at `limit` brands; the check and
 * the update are one statement, so two concurrent requests can't both take the last slot.
 */
export async function setBrandTracked(db: D1Database, id: string, tracked: boolean, limit = TRACKED_BRANDS_LIMIT): Promise<SetTrackedOutcome> {
  if (!tracked) {
    const res = await db.prepare(`UPDATE brands SET tracked = 0 WHERE id = ?`).bind(id).run();
    const count = await countTrackedBrands(db);
    return (res.meta?.changes ?? 0) > 0 ? { ok: true, tracked: false, tracked_count: count } : { ok: false, reason: 'not_found', tracked_count: count };
  }
  const res = await db
    .prepare(
      `UPDATE brands SET tracked = 1
       WHERE id = ? AND last_fetched_at IS NOT NULL
         AND (tracked = 1 OR (SELECT COUNT(*) FROM brands WHERE tracked = 1) < ?)`,
    )
    .bind(id, limit)
    .run();
  const count = await countTrackedBrands(db);
  if ((res.meta?.changes ?? 0) > 0) return { ok: true, tracked: true, tracked_count: count };
  const row = await db.prepare(`SELECT last_fetched_at FROM brands WHERE id = ?`).bind(id).first<{ last_fetched_at: string | null }>();
  return { ok: false, reason: !row ? 'not_found' : !row.last_fetched_at ? 'not_fetched' : 'limit', tracked_count: count };
}

export async function touchBrandRefreshed(db: D1Database, id: string, iso: string): Promise<void> {
  await db.prepare(`UPDATE brands SET last_refreshed_at = ? WHERE id = ?`).bind(iso, id).run();
}

function toStoredAd(row: AdRow, nowIso: string): StoredAd {
  let analysis: AdAnalysis | null = null;
  if (row.analysis_json) {
    try {
      const parsed = JSON.parse(row.analysis_json) as AdAnalysis;
      analysis = parsed && typeof parsed === 'object' ? { ...parsed, hook: cleanHook(parsed.hook) } : null;
    } catch {
      analysis = null;
    }
  }
  return { ...rowToAd(row, nowIso), analysis, analysis_latency_ms: row.analysis_latency_ms };
}

/**
 * What changed for a brand in the last `days` days, from D1 only (0 credits): ads new to the index (newAdSql) and
 * ads that stopped in the window (stopped by a complete re-fetch, or reported ended by the platform).
 */
export async function getBrandChanges(
  db: D1Database,
  brandId: string,
  days: number,
  nowMs = Date.now(),
  limit = 60,
): Promise<{ new_ads: StoredAd[]; stopped_ads: StoredAd[]; new_total: number; stopped_total: number }> {
  const w = newAdWindow(days, nowMs);
  const nowStr = new Date(nowMs).toISOString();
  const [fresh, stopped, totals] = await db.batch<AdRow & { new_total?: number; stopped_total?: number }>([
    db
      .prepare(`SELECT a.* FROM ads a WHERE a.brand_id = ? AND ${newAdSql()} ORDER BY a.first_seen_at DESC, a.started_at DESC LIMIT ?`)
      .bind(brandId, w.since, w.launchedAfter, limit),
    db
      .prepare(`SELECT a.* FROM ads a WHERE a.brand_id = ? AND a.status = 'stopped' AND a.ended_at >= ? ORDER BY a.ended_at DESC LIMIT ?`)
      .bind(brandId, w.since, limit),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM ads a WHERE a.brand_id = ?1 AND ${newAdSql('?2', '?3')}) AS new_total,
                (SELECT COUNT(*) FROM ads a WHERE a.brand_id = ?1 AND a.status = 'stopped' AND a.ended_at >= ?2) AS stopped_total`,
      )
      .bind(brandId, w.since, w.launchedAfter),
  ]);
  const t = (totals?.results?.[0] ?? {}) as { new_total?: number; stopped_total?: number };
  return {
    new_ads: (fresh?.results ?? []).map((r) => toStoredAd(r, nowStr)),
    stopped_ads: (stopped?.results ?? []).map((r) => toStoredAd(r, nowStr)),
    new_total: Number(t.new_total) || 0,
    stopped_total: Number(t.stopped_total) || 0,
  };
}

/* ------------------------------------------------------------------ */
/* Index search (0 credits: reads D1 only — see migrations/0008)       */
/* ------------------------------------------------------------------ */

/** Columns a search result needs (never raw_json). */
const INDEX_AD_COLUMNS = `a.id, a.external_id, a.brand_id, a.platform, a.status, a.started_at, a.ended_at, a.first_seen_at, a.last_seen_at,
  a.copy, a.headline, a.cta, a.landing_url, a.media_type, a.format_detail, a.media_url, a.thumbnail_url, a.transcript,
  a.ad_library_url, a.analysis_json, a.analysis_latency_ms`;

/** Ads with something to look at or read (the grid folds bare ones away, so search never returns them). */
const INDEX_HAS_CONTENT_SQL = `(TRIM(COALESCE(a.copy, '')) != ''
  OR (a.platform != 'google' AND TRIM(COALESCE(a.headline, '')) != '')
  OR a.thumbnail_url IS NOT NULL
  OR (a.media_type != 'video' AND a.media_url IS NOT NULL)
  OR TRIM(COALESCE(a.transcript, '')) != '')`;

/** Days an ad ran (to now while active), for ordering only; the response computes days_running in code. */
const INDEX_DAYS_SQL = `(julianday(CASE WHEN a.status = 'stopped' AND a.ended_at IS NOT NULL THEN a.ended_at ELSE 'now' END) - julianday(a.started_at))`;

/** bm25 column weights, in ads_fts column order: brand, headline, copy, hook, angle, cta, landing, transcript. */
const INDEX_BM25 = `bm25(ads_fts, 4.0, 3.0, 1.5, 3.0, 1.5, 1.0, 2.0, 0.5)`;

type IndexRow = Parameters<typeof rowToAd>[0] & { b_name: string | null; b_query: string | null; b_domain: string | null };

export interface IndexSearchOptions {
  terms: SearchTerm[];
  platform?: Platform;
  format?: MediaType;
  activeOnly?: boolean;
  sort: IndexSearchSort;
  limit: number;
  offset: number;
  nowIso: string;
}

export interface IndexSearchRows {
  hits: IndexSearchHit[];
  total: number;
  match: IndexSearchMatch;
  /** `like` when the FTS index is missing (0008 not applied yet) and a slower substring scan answered instead. */
  engine: 'fts' | 'like' | 'none';
}

function indexRowToHit(row: IndexRow, nowIso: string): IndexSearchHit {
  let analysis: AdWithAnalysis['analysis'] = null;
  if (row.analysis_json) {
    try {
      const parsed = JSON.parse(row.analysis_json) as AdAnalysis;
      analysis = parsed && typeof parsed === 'object' ? { ...parsed, hook: cleanHook(parsed.hook) } : null;
    } catch {
      analysis = null;
    }
  }
  const ad: AdWithAnalysis = { ...rowToAd(row, nowIso), analysis, analysis_latency_ms: row.analysis_latency_ms };
  return {
    ad,
    brand: { id: row.brand_id, name: row.b_name || row.b_query || row.brand_id, query: row.b_query || row.b_domain || row.brand_id, domain: row.b_domain },
  };
}

function indexOrderSql(sort: IndexSearchSort, withScore: boolean): string {
  // Ties end on the primary key, so pages never overlap or skip.
  if (sort === 'newest') return `a.started_at IS NULL, a.started_at DESC, a.first_seen_at DESC, a.brand_id, a.id`;
  if (sort === 'relevance' && withScore) return `score ASC, COALESCE(${INDEX_DAYS_SQL}, -1) DESC, a.brand_id, a.id`;
  return `COALESCE(${INDEX_DAYS_SQL}, -1) DESC, a.started_at DESC, a.brand_id, a.id`;
}

/**
 * Full-text search over every saved ad, across brands. `terms` come from parseSearchQuery (already safe); an empty
 * list browses the index instead. When no ad matches every term, ads matching any of them are returned (`match: any`).
 */
export async function searchIndexedAds(db: D1Database, opts: IndexSearchOptions): Promise<IndexSearchRows> {
  const filters: string[] = [INDEX_HAS_CONTENT_SQL];
  const filterBinds: unknown[] = [];
  if (opts.platform) {
    filters.push('a.platform = ?');
    filterBinds.push(opts.platform);
  }
  if (opts.format) {
    filters.push('a.media_type = ?');
    filterBinds.push(opts.format);
  }
  if (opts.activeOnly) filters.push(`a.status = 'active'`);
  const page = [opts.limit, opts.offset];

  const run = async (sql: string, countSql: string, binds: unknown[]) => {
    const [rows, count] = await db.batch([db.prepare(sql).bind(...binds, ...page), db.prepare(countSql).bind(...binds)]);
    const total = Number((count?.results?.[0] as { n?: number } | undefined)?.n) || 0;
    return { hits: ((rows?.results ?? []) as IndexRow[]).map((r) => indexRowToHit(r, opts.nowIso)), total };
  };

  if (opts.terms.length === 0) {
    const where = filters.join(' AND ');
    const res = await run(
      `SELECT ${INDEX_AD_COLUMNS}, b.display_name AS b_name, b.query AS b_query, b.domain AS b_domain
       FROM ads a JOIN brands b ON b.id = a.brand_id WHERE ${where}
       ORDER BY ${indexOrderSql(opts.sort === 'relevance' ? 'longest' : opts.sort, false)} LIMIT ? OFFSET ?`,
      `SELECT COUNT(*) AS n FROM ads a JOIN brands b ON b.id = a.brand_id WHERE ${where}`,
      filterBinds,
    );
    return { ...res, match: 'browse', engine: 'none' };
  }

  const loose = looseTerms(opts.terms);
  const modes: ('all' | 'any')[] = opts.terms.length > 1 && loose.length > 0 ? ['all', 'any'] : ['all'];
  const termsFor = (mode: 'all' | 'any') => (mode === 'all' ? opts.terms : loose);
  try {
    for (const mode of modes) {
      const match = buildFtsMatch(termsFor(mode), mode)!;
      const where = ['ads_fts MATCH ?', ...filters].join(' AND ');
      const res = await run(
        `SELECT ${INDEX_AD_COLUMNS}, b.display_name AS b_name, b.query AS b_query, b.domain AS b_domain, ${INDEX_BM25} AS score
         FROM ads_fts JOIN ads a ON a.rowid = ads_fts.rowid JOIN brands b ON b.id = a.brand_id
         WHERE ${where} ORDER BY ${indexOrderSql(opts.sort, true)} LIMIT ? OFFSET ?`,
        `SELECT COUNT(*) AS n FROM ads_fts JOIN ads a ON a.rowid = ads_fts.rowid JOIN brands b ON b.id = a.brand_id WHERE ${where}`,
        [match, ...filterBinds],
      );
      if (res.total > 0 || mode === modes[modes.length - 1]) return { ...res, match: mode, engine: 'fts' };
    }
  } catch (err) {
    // Only a missing index falls back; any other error is real.
    if (!/no such table: (main\.)?ads_fts\b|no such module: fts5/i.test(err instanceof Error ? err.message : String(err))) throw err;
  }

  // Fallback without the FTS index: substring match on each word (letters and digits only, so no LIKE wildcards).
  const fields = ['a.copy', 'a.headline', 'a.cta', 'a.landing_url', 'a.transcript', 'a.analysis_json', 'b.display_name', 'b.query', 'b.domain'];
  const tokenSql = `(${fields.map((f) => `${f} LIKE ?`).join(' OR ')})`;
  for (const mode of modes) {
    const tokens = termTokens(termsFor(mode)).slice(0, 8);
    const where = [`(${tokens.map(() => tokenSql).join(mode === 'all' ? ' AND ' : ' OR ')})`, ...filters].join(' AND ');
    const binds = [...tokens.flatMap((t) => fields.map(() => `%${t}%`)), ...filterBinds];
    const res = await run(
      `SELECT ${INDEX_AD_COLUMNS}, b.display_name AS b_name, b.query AS b_query, b.domain AS b_domain
       FROM ads a JOIN brands b ON b.id = a.brand_id WHERE ${where}
       ORDER BY ${indexOrderSql(opts.sort === 'relevance' ? 'longest' : opts.sort, false)} LIMIT ? OFFSET ?`,
      `SELECT COUNT(*) AS n FROM ads a JOIN brands b ON b.id = a.brand_id WHERE ${where}`,
      binds,
    );
    if (res.total > 0 || mode === modes[modes.length - 1]) return { ...res, match: mode, engine: 'like' };
  }
  return { hits: [], total: 0, match: 'all', engine: 'like' };
}

/** What the index holds: ads, brands, AI breakdowns, and ads per platform and format. */
export async function indexStats(db: D1Database): Promise<Omit<IndexStats, 'mode'>> {
  const [totals, byPlatform, byFormat] = await db.batch([
    db.prepare(
      `SELECT COUNT(*) AS ads,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
              COUNT(DISTINCT brand_id) AS brands,
              SUM(CASE WHEN analysis_json IS NOT NULL THEN 1 ELSE 0 END) AS analyzed,
              MAX(last_seen_at) AS updated_at
       FROM ads`,
    ),
    db.prepare(`SELECT platform AS k, COUNT(*) AS n FROM ads GROUP BY platform`),
    db.prepare(`SELECT media_type AS k, COUNT(*) AS n FROM ads GROUP BY media_type`),
  ]);
  const t = (totals?.results?.[0] ?? {}) as { ads?: number; active?: number; brands?: number; analyzed?: number; updated_at?: string | null };
  const tally = <K extends string>(rows: unknown[] | undefined): Partial<Record<K, number>> => {
    const out: Partial<Record<K, number>> = {};
    for (const r of (rows ?? []) as { k: string | null; n: number }[]) if (r.k) out[r.k as K] = Number(r.n) || 0;
    return out;
  };
  return {
    ads: Number(t.ads) || 0,
    active: Number(t.active) || 0,
    brands: Number(t.brands) || 0,
    analyzed: Number(t.analyzed) || 0,
    platforms: tally<Platform>(byPlatform?.results),
    formats: tally<MediaType>(byFormat?.results),
    updated_at: t.updated_at ?? null,
  };
}

/**
 * Register a brand only if it's new — never renames or re-queries a brand someone already audited. Used when ads
 * reach the index from a side path (competitor verification) rather than an audit; `last_fetched_at` stays NULL, so
 * such brands are searchable but don't appear in the Brands list until they're audited.
 */
export async function ensureBrand(db: D1Database, brand: BrandInfo): Promise<void> {
  await db
    .prepare(`INSERT OR IGNORE INTO brands (id, query, domain, display_name) VALUES (?, ?, ?, ?)`)
    .bind(brand.id, brand.query, brand.domain, brand.display_name)
    .run();
}
