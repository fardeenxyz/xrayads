/**
 * Track a brand → see what's new. Tracked brands are re-fetched by the scheduled Cron refresh (ad lists only — see
 * refreshTrackedBrand in engine.ts and refreshTrackedBrands in ../refresh.ts); everything here reads D1 only, 0 credits.
 * Demo Mode never writes: its "what's new" is derived from the fixtures in memory.
 */
import type { AdWithAnalysis, BrandChanges, BrandListEntry, TrackResult, WhatsNewResult } from '../../shared/types';
import { DAY_MS, displayNameFromInput, normalizeDomain, platformLabel, slugifyBrand } from '../../shared/format';
import type { TrackBrandInput, WhatsNewInput } from '../../shared/schemas';
import { isDemo, type RuntimeConfig } from '../env';
import { getBrandChanges, getTrackedBrands, setBrandTracked, TRACKED_BRANDS_LIMIT } from './d1';
import { buildDemoAds, DEMO_BRANDS, DEMO_NOTICE, demoStoppedAd, resolveDemoBrand, type DemoBrandDef } from './demo';

export const DEFAULT_CHANGES_DAYS = 7;

/** A tracking request that can't be done; `status` is the HTTP status the REST API answers with. */
export class TrackingError extends Error {
  status: 400 | 404 | 409;
  constructor(message: string, status: 400 | 404 | 409) {
    super(message);
    this.name = 'TrackingError';
    this.status = status;
  }
}

interface BrandTrackingRow {
  id: string;
  query: string;
  domain: string | null;
  display_name: string | null;
  last_fetched_at: string | null;
  last_refreshed_at: string | null;
  tracked: number;
}

const BRAND_COLUMNS = 'id, query, domain, display_name, last_fetched_at, last_refreshed_at, tracked';

/** Lookup options: `exact` matches the brand id only (REST routes); otherwise domain and name match too (MCP). */
export interface FindOptions {
  exact?: boolean;
}

/** A saved brand by id, or (for MCP callers) by the domain or name it was audited as. */
export async function findBrand(db: D1Database, idOrName: string, opts: FindOptions = {}): Promise<BrandTrackingRow | null> {
  const raw = idOrName.trim();
  if (!raw) return null;
  const byId = await db.prepare(`SELECT ${BRAND_COLUMNS} FROM brands WHERE id = ?`).bind(raw).first<BrandTrackingRow>();
  if (byId || opts.exact) return byId ?? null;
  const slug = slugifyBrand(raw);
  const domain = normalizeDomain(raw);
  return db
    .prepare(
      `SELECT ${BRAND_COLUMNS} FROM brands
       WHERE id = ?1 OR (?2 IS NOT NULL AND domain = ?2) OR lower(display_name) = lower(?3) OR lower(query) = lower(?3)
       ORDER BY last_fetched_at IS NULL, last_fetched_at DESC LIMIT 1`,
    )
    .bind(slug, domain, raw)
    .first<BrandTrackingRow>();
}

function brandName(row: { display_name: string | null; query: string }): string {
  return row.display_name || displayNameFromInput(row.query);
}

/* ------------------------------------------------------------------ */
/* Track / untrack                                                     */
/* ------------------------------------------------------------------ */

/** Track or untrack a saved brand (live only). Throws TrackingError when it can't. */
export async function setTracking(db: D1Database, idOrName: string, tracked: boolean, opts: FindOptions = {}): Promise<TrackResult> {
  const row = await findBrand(db, idOrName, opts);
  if (!row) throw new TrackingError(`No saved brand "${idOrName.slice(0, 80)}". Audit it first (teardown_brand or fetch_brand_ads), then track it.`, 404);
  const out = await setBrandTracked(db, row.id, tracked, TRACKED_BRANDS_LIMIT);
  const name = brandName(row);
  if (!out.ok) {
    if (out.reason === 'limit') {
      throw new TrackingError(`You're already tracking ${out.tracked_count} of ${TRACKED_BRANDS_LIMIT} brands. Untrack one to track ${name}.`, 409);
    }
    if (out.reason === 'not_fetched') throw new TrackingError(`${name} hasn't been audited yet. Run an audit first, then track it.`, 409);
    throw new TrackingError(`No saved brand "${idOrName.slice(0, 80)}".`, 404);
  }
  return {
    mode: 'live',
    brand_id: row.id,
    tracked: out.tracked,
    tracked_count: out.tracked_count,
    tracked_limit: TRACKED_BRANDS_LIMIT,
    message: out.tracked
      ? `Tracking ${name}: the scheduled refresh re-checks its ad libraries for new and stopped ads (no AI calls).`
      : `Stopped tracking ${name}.`,
  };
}

/** track_brand (MCP / POST /api/tools/track_brand). Demo Mode answers without saving anything. */
export async function trackBrandTool(db: D1Database, cfg: RuntimeConfig, input: TrackBrandInput, opts?: { demo?: boolean }): Promise<TrackResult> {
  const tracked = input.tracked ?? true;
  if (isDemo(cfg, opts?.demo)) {
    const { def } = resolveDemoBrand(input.brand_or_domain);
    return {
      mode: 'demo',
      brand_id: def.id,
      tracked,
      tracked_count: 0,
      tracked_limit: TRACKED_BRANDS_LIMIT,
      message: 'Demo mode: tracking is not saved. Turn Demo Mode off to track a real brand.',
    };
  }
  return setTracking(db, input.brand_or_domain, tracked);
}

/* ------------------------------------------------------------------ */
/* What changed                                                        */
/* ------------------------------------------------------------------ */

export function clampDays(days: unknown): number {
  const n = Math.floor(Number(days));
  return Number.isFinite(n) && n >= 1 ? Math.min(30, n) : DEFAULT_CHANGES_DAYS;
}

/** New and stopped ads for one saved brand (null when there is no such brand). D1 only, 0 credits. */
export async function brandChanges(db: D1Database, idOrName: string, days: number, nowMs = Date.now(), opts: FindOptions = {}): Promise<BrandChanges | null> {
  const row = await findBrand(db, idOrName, opts);
  if (!row) return null;
  return changesForRow(db, row, days, nowMs);
}

async function changesForRow(db: D1Database, row: BrandTrackingRow, days: number, nowMs: number): Promise<BrandChanges> {
  const c = await getBrandChanges(db, row.id, days, nowMs);
  const notices: string[] = [];
  if (!row.last_refreshed_at && row.tracked === 1) notices.push('Tracking started: the first scheduled check will compare against this audit.');
  return {
    mode: 'live',
    brand: { id: row.id, name: brandName(row), domain: row.domain },
    days,
    since: new Date(nowMs - days * DAY_MS).toISOString(),
    tracked: row.tracked === 1,
    last_refreshed_at: row.last_refreshed_at,
    last_fetched_at: row.last_fetched_at,
    new_ads: c.new_ads,
    stopped_ads: c.stopped_ads,
    new_total: c.new_total,
    stopped_total: c.stopped_total,
    notices,
  };
}

/* ------------------------------------------------------------------ */
/* Demo: a stand-in "what's new" from the fixtures, never saved        */
/* ------------------------------------------------------------------ */

/** Demo brands shown as tracked in Demo Mode (Ridgeline Supply, Halcyon Greens, Beacon). */
const DEMO_TRACKED_IDS = DEMO_BRANDS.slice(0, 3).map((d) => d.id);

function demoHash(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** A fixture brand's recent changes: its most recently launched ads, "first seen" over the last few days, plus one stopped ad. */
export function demoBrandChanges(def: DemoBrandDef, days: number, nowMs = Date.now()): BrandChanges {
  const since = nowMs - days * DAY_MS;
  const all = buildDemoAds(def, nowMs);
  const count = 1 + (demoHash(def.id) % 3);
  const newest = all.slice().sort((a, b) => Date.parse(b.started_at ?? '') - Date.parse(a.started_at ?? '')).slice(0, count);
  // Same story the live rule tells: launched a day before the tracker first saw it, inside the window.
  const new_ads: AdWithAnalysis[] = newest.map((ad, i) => {
    const firstSeen = Math.max(since + 3_600_000, nowMs - (i + 1) * DAY_MS);
    const started = firstSeen - DAY_MS;
    return {
      ...ad,
      started_at: new Date(started).toISOString(),
      days_running: Math.floor((nowMs - started) / DAY_MS),
      first_seen_at: new Date(firstSeen).toISOString(),
    };
  });
  const stopped = demoStoppedAd(def, nowMs);
  const stopped_ads = stopped.ended_at && Date.parse(stopped.ended_at) >= since ? [stopped] : [];
  return {
    mode: 'demo',
    brand: { id: def.id, name: def.name, domain: def.domain },
    days,
    since: new Date(since).toISOString(),
    tracked: DEMO_TRACKED_IDS.includes(def.id),
    last_refreshed_at: new Date(nowMs - 3 * 3_600_000).toISOString(),
    last_fetched_at: new Date(nowMs - 3 * 3_600_000).toISOString(),
    new_ads,
    stopped_ads,
    new_total: new_ads.length,
    stopped_total: stopped_ads.length,
    notices: [DEMO_NOTICE],
  };
}

/** GET /api/brands in Demo Mode: the fixture brands, three of them shown as tracked, with their "new this week" counts. */
export function demoBrandList(nowMs = Date.now()): { mode: 'demo'; brands: BrandListEntry[]; tracking: { count: number; limit: number } } {
  const brands = DEMO_BRANDS.map((def): BrandListEntry => {
    const c = demoBrandChanges(def, DEFAULT_CHANGES_DAYS, nowMs);
    return {
      id: def.id,
      query: def.query,
      domain: def.domain,
      display_name: def.name,
      last_fetched_at: c.last_fetched_at,
      last_refreshed_at: c.tracked ? c.last_refreshed_at : null,
      tracked: c.tracked,
      new_ads_7d: c.new_total,
      profiles: null,
    };
  }).sort((a, b) => Number(b.tracked) - Number(a.tracked));
  return { mode: 'demo', brands, tracking: { count: brands.filter((b) => b.tracked).length, limit: TRACKED_BRANDS_LIMIT } };
}

/** The demo fixture behind an id or name (`ridgeline`, `ridgelinesupply.com`); null when nothing matches. */
export function demoBrandFor(idOrName: string): DemoBrandDef | null {
  const { def, matched } = resolveDemoBrand(idOrName);
  return matched ? def : null;
}

/* ------------------------------------------------------------------ */
/* whats_new                                                           */
/* ------------------------------------------------------------------ */

/** whats_new: new + stopped ads across tracked brands (or one brand), with a Markdown digest. D1 only, 0 credits. */
export async function whatsNew(db: D1Database, cfg: RuntimeConfig, input: WhatsNewInput, opts?: { demo?: boolean }): Promise<WhatsNewResult> {
  const days = clampDays(input.days);
  const nowMs = Date.now();
  const since = new Date(nowMs - days * DAY_MS).toISOString();
  const notices: string[] = [];
  let brands: BrandChanges[];
  let mode: 'demo' | 'live' = 'live';

  if (isDemo(cfg, opts?.demo)) {
    mode = 'demo';
    notices.push(DEMO_NOTICE);
    const defs = input.brand_or_domain ? [resolveDemoBrand(input.brand_or_domain).def] : DEMO_BRANDS.filter((d) => DEMO_TRACKED_IDS.includes(d.id));
    brands = defs.map((d) => ({ ...demoBrandChanges(d, days, nowMs), notices: [] }));
  } else if (input.brand_or_domain) {
    const one = await brandChanges(db, input.brand_or_domain, days, nowMs);
    if (!one) throw new TrackingError(`No saved brand "${input.brand_or_domain.slice(0, 80)}". Audit it first with teardown_brand.`, 404);
    brands = [one];
  } else {
    const rows = await getTrackedBrands(db, TRACKED_BRANDS_LIMIT);
    if (rows.length === 0) notices.push('No tracked brands yet. Track one with track_brand (or the bell on the Brands page) after auditing it.');
    brands = await Promise.all(
      rows.map((r) =>
        changesForRow(
          db,
          { id: r.id, query: r.query, domain: r.domain, display_name: r.display_name, last_fetched_at: r.last_fetched_at, last_refreshed_at: r.last_refreshed_at ?? null, tracked: 1 },
          days,
          nowMs,
        ),
      ),
    );
    brands.sort((a, b) => b.new_total - a.new_total || b.stopped_total - a.stopped_total || a.brand.name.localeCompare(b.brand.name));
  }

  const result: WhatsNewResult = {
    mode,
    days,
    since,
    brands,
    total_new: brands.reduce((n, b) => n + b.new_total, 0),
    total_stopped: brands.reduce((n, b) => n + b.stopped_total, 0),
    markdown: '',
    notices,
  };
  result.markdown = whatsNewMarkdown(result);
  return result;
}

function compactAd(ad: AdWithAnalysis) {
  const copy = (ad.copy ?? '').trim().replace(/\s+/g, ' ');
  return {
    id: ad.id,
    platform: ad.platform,
    status: ad.status,
    started_at: ad.started_at,
    first_seen_at: ad.first_seen_at ?? null,
    ended_at: ad.ended_at,
    days_running: ad.days_running,
    format: ad.format_detail || ad.media_type,
    hook: ad.analysis?.hook || null,
    headline: ad.headline,
    copy: copy.length > 240 ? `${copy.slice(0, 239)}…` : copy,
    cta: ad.cta,
    landing_url: ad.landing_url,
    ad_library_url: ad.ad_library_url,
  };
}

/** whats_new for MCP / the tools endpoint: per-brand ads trimmed to what an assistant needs (no transcripts or raw media). */
export function compactWhatsNew(r: WhatsNewResult) {
  return {
    ...r,
    brands: r.brands.map((b) => ({ ...b, new_ads: b.new_ads.slice(0, 20).map(compactAd), stopped_ads: b.stopped_ads.slice(0, 10).map(compactAd) })),
  };
}

/** One short line for an ad: platform, its hook / headline / first line of copy, and how long it has run. */
export function adLine(ad: AdWithAnalysis): string {
  const text = (ad.analysis?.hook || ad.headline || (ad.copy ?? '').split('\n').find((l) => l.trim()) || '').trim().replace(/\s+/g, ' ');
  const short = text.length > 90 ? `${text.slice(0, 89)}…` : text;
  const days = ad.days_running != null ? ` · ${ad.days_running}d` : '';
  return `${platformLabel(ad.platform)}${short ? ` — “${short}”` : ''}${days}`;
}

export function whatsNewMarkdown(r: Omit<WhatsNewResult, 'markdown'>): string {
  const lines = [`# What's new — last ${r.days} day${r.days === 1 ? '' : 's'}`, ''];
  if (r.brands.length === 0) {
    lines.push('_No tracked brands yet._');
    return lines.join('\n');
  }
  lines.push(`${r.total_new} new ad${r.total_new === 1 ? '' : 's'} and ${r.total_stopped} stopped across ${r.brands.length} brand${r.brands.length === 1 ? '' : 's'}.`, '');
  for (const b of r.brands) {
    lines.push(`## ${b.brand.name}${b.brand.domain ? ` (${b.brand.domain})` : ''} — ${b.new_total} new, ${b.stopped_total} stopped`);
    for (const ad of b.new_ads.slice(0, 10)) lines.push(`- New · ${adLine(ad)}${ad.ad_library_url ? ` · [ad library](${ad.ad_library_url})` : ''}`);
    for (const ad of b.stopped_ads.slice(0, 5)) lines.push(`- Stopped · ${adLine(ad)}`);
    if (b.new_total === 0 && b.stopped_total === 0) lines.push('- No changes.');
    lines.push('');
  }
  lines.push('_Generated by XrayAds · read from the saved index (0 credits)._');
  return lines.join('\n');
}
