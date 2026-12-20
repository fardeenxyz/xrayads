import type { SearchAdsInput } from '../../shared/schemas';
import type { AdWithAnalysis, IndexSearchHit, IndexSearchResult, IndexSearchSort, IndexStats, MediaType, Platform } from '../../shared/types';
import { PLATFORM_SHORT_LABELS } from '../../shared/types';
import { byLongevity } from '../../shared/format';
import { canRunLive, readConfig, type Env } from '../env';
import { indexStats, searchIndexedAds } from './d1';
import { DEMO_BRANDS, buildDemoAds } from './demo';
import { looseTerms, parseSearchQuery, scoreFields, snippetAround, termTokens, type SearchTerm } from './fts';

/**
 * Search the ad index: every ad any teardown has saved, across brands and platforms. Reads D1 only (0 credits,
 * no AI). Demo Mode searches the demo fixtures in memory, so the page works with no keys and no database.
 */

export const SEARCH_DEFAULT_LIMIT = 24;

const DEMO_SEARCH_NOTICE = 'Demo mode: searching the sample index (fictional brands and ad copy). Turn Demo Mode off to search ads saved from live teardowns.';

/**
 * Demo when asked for, when DEMO_MODE=true, or when live mode isn't configured — the engine's rule, so `demo=0`
 * can't read the saved index on a deployment that runs in demo because it has no keys.
 */
function useDemo(env: Env, requested?: boolean): boolean {
  if (requested) return true;
  const cfg = readConfig(env);
  if (cfg.demoEnv) return true;
  // An invalid AI config doesn't stop reading the index: only missing keys (nothing could have been fetched) do.
  return !cfg.configError && !canRunLive(cfg);
}

export async function searchAds(env: Env, input: SearchAdsInput, opts?: { demo?: boolean; defaultLimit?: number }): Promise<IndexSearchResult> {
  const started = Date.now();
  const query = (input.query ?? '').trim();
  const terms = parseSearchQuery(query);
  const sort: IndexSearchSort = input.sort ?? (terms.length ? 'relevance' : 'longest');
  const limit = input.limit ?? opts?.defaultLimit ?? SEARCH_DEFAULT_LIMIT;
  const offset = input.offset ?? 0;
  const base = { query, sort, limit, offset, credits_used: 0 as const };

  if (useDemo(env, opts?.demo)) {
    const { hits, total, match } = demoSearch(terms, input, sort, limit, offset, Date.now());
    return { ...base, mode: 'demo', match, total, results: hits, took_ms: Date.now() - started, notices: [DEMO_SEARCH_NOTICE] };
  }

  const res = await searchIndexedAds(env.DB, {
    terms,
    platform: input.platform,
    format: input.format,
    activeOnly: input.active_only,
    sort,
    limit,
    offset,
    nowIso: new Date().toISOString(),
  });
  if (res.engine === 'like') console.warn('[xrayads] ads_fts is missing: search fell back to a LIKE scan. Apply migration 0008_ads_fts.sql.');
  return { ...base, mode: 'live', match: res.match, total: res.total, results: res.hits, took_ms: Date.now() - started, notices: [] };
}

export async function getIndexStats(env: Env, opts?: { demo?: boolean }): Promise<IndexStats> {
  if (useDemo(env, opts?.demo)) return demoStats(Date.now());
  return { mode: 'live', ...(await indexStats(env.DB)) };
}

/* ------------------------------------------------------------------ */
/* Demo index (in memory)                                              */
/* ------------------------------------------------------------------ */

function demoIndex(nowMs: number): IndexSearchHit[] {
  return DEMO_BRANDS.flatMap((def) =>
    buildDemoAds(def, nowMs).map((ad) => ({ ad, brand: { id: def.id, name: def.name, query: def.query, domain: def.domain } })),
  );
}

/** Same fields and weights as the D1 index (migrations/0008 + INDEX_BM25 in d1.ts). */
function demoScore(hit: IndexSearchHit, terms: SearchTerm[], mode: 'all' | 'any'): number {
  const { ad, brand } = hit;
  return scoreFields(
    [
      { text: `${brand.name} ${brand.query} ${brand.domain ?? ''}`, weight: 4 },
      { text: ad.headline, weight: 3 },
      { text: ad.copy, weight: 1.5 },
      { text: ad.analysis?.hook, weight: 3 },
      { text: ad.analysis ? `${ad.analysis.angle} ${ad.analysis.offer}` : null, weight: 1.5 },
      { text: ad.cta, weight: 1 },
      { text: ad.landing_url, weight: 2 },
      { text: ad.transcript, weight: 0.5 },
    ],
    terms,
    mode,
  );
}

function sortHits(list: { hit: IndexSearchHit; score: number }[], sort: IndexSearchSort): IndexSearchHit[] {
  const started = (a: AdWithAnalysis) => (a.started_at ? Date.parse(a.started_at) : 0);
  return list
    .sort((x, y) => {
      if (sort === 'relevance' && y.score !== x.score) return y.score - x.score;
      const tie = x.hit.brand.id.localeCompare(y.hit.brand.id) || x.hit.ad.id.localeCompare(y.hit.ad.id);
      if (sort === 'newest') return started(y.hit.ad) - started(x.hit.ad) || byLongevity(x.hit.ad, y.hit.ad) || tie;
      return byLongevity(x.hit.ad, y.hit.ad) || tie;
    })
    .map((x) => x.hit);
}

function demoSearch(
  terms: SearchTerm[],
  input: SearchAdsInput,
  sort: IndexSearchSort,
  limit: number,
  offset: number,
  nowMs: number,
): { hits: IndexSearchHit[]; total: number; match: IndexSearchResult['match'] } {
  const pool = demoIndex(nowMs).filter(
    ({ ad }) =>
      (!input.platform || ad.platform === input.platform) &&
      (!input.format || ad.media_type === input.format) &&
      (!input.active_only || ad.status === 'active'),
  );
  if (terms.length === 0) {
    const all = sortHits(pool.map((hit) => ({ hit, score: 0 })), sort === 'relevance' ? 'longest' : sort);
    return { hits: all.slice(offset, offset + limit), total: all.length, match: 'browse' };
  }
  const loose = looseTerms(terms);
  const modes: ('all' | 'any')[] = terms.length > 1 && loose.length > 0 ? ['all', 'any'] : ['all'];
  for (const mode of modes) {
    const scored = pool.map((hit) => ({ hit, score: demoScore(hit, mode === 'all' ? terms : loose, mode) })).filter((x) => x.score > 0);
    if (scored.length > 0 || mode === modes[modes.length - 1]) {
      const sorted = sortHits(scored, sort);
      return { hits: sorted.slice(offset, offset + limit), total: sorted.length, match: mode };
    }
  }
  return { hits: [], total: 0, match: 'all' };
}

function demoStats(nowMs: number): IndexStats {
  const ads = demoIndex(nowMs).map((h) => h.ad);
  const platforms: Partial<Record<Platform, number>> = {};
  const formats: Partial<Record<MediaType, number>> = {};
  for (const ad of ads) {
    platforms[ad.platform] = (platforms[ad.platform] ?? 0) + 1;
    formats[ad.media_type] = (formats[ad.media_type] ?? 0) + 1;
  }
  return {
    mode: 'demo',
    ads: ads.length,
    active: ads.filter((a) => a.status === 'active').length,
    brands: DEMO_BRANDS.length,
    analyzed: ads.filter((a) => a.analysis).length,
    platforms,
    formats,
    updated_at: new Date(nowMs).toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Compact form for agents (MCP search_ads, POST /api/tools/search_ads) */
/* ------------------------------------------------------------------ */

export interface CompactSearchAd {
  ad_id: string;
  brand: string;
  brand_domain: string | null;
  platform: Platform;
  format: string;
  status: 'active' | 'stopped';
  days_running: number | null;
  started_at: string | null;
  hook: string | null;
  snippet: string;
  cta: string | null;
  landing_url: string | null;
  ad_library_url: string | null;
}

export interface CompactSearchResult {
  mode: 'demo' | 'live';
  query: string;
  match: IndexSearchResult['match'];
  total: number;
  offset: number;
  credits_used: 0;
  results: CompactSearchAd[];
  notices: string[];
  markdown: string;
}

export function compactSearchResult(r: IndexSearchResult): CompactSearchResult {
  const tokens = termTokens(parseSearchQuery(r.query));
  const results: CompactSearchAd[] = r.results.map(({ ad, brand }) => ({
    ad_id: ad.id,
    brand: brand.name,
    brand_domain: brand.domain,
    platform: ad.platform,
    format: ad.format_detail || ad.media_type,
    status: ad.status,
    days_running: ad.days_running,
    started_at: ad.started_at,
    hook: ad.analysis?.hook || null,
    snippet: snippetAround(ad.copy || ad.headline || ad.transcript, tokens, 200),
    cta: ad.cta,
    landing_url: ad.landing_url,
    ad_library_url: ad.ad_library_url,
  }));
  const range = results.length > 0 && results.length < r.total ? `, showing ${r.offset + 1}–${r.offset + results.length}` : '';
  const head =
    r.match === 'browse'
      ? `## Longest-running ads in the index (${r.total}${range})`
      : `## Ads matching "${r.query}" (${r.total}${r.match === 'any' ? ', matching some of the words' : ''}${range})`;
  const lines = results.map((a, i) => {
    const days = a.days_running != null ? `${a.days_running} days${a.status === 'stopped' ? ', stopped' : ''}` : a.status;
    const text = a.hook ? `“${a.hook}”` : a.snippet ? `“${a.snippet}”` : '(no text)';
    return `${r.offset + i + 1}. **${a.brand}** · ${PLATFORM_SHORT_LABELS[a.platform]} · ${a.format} · ${days} — ${text}${a.landing_url ? ` → ${a.landing_url}` : ''}`;
  });
  const markdown = [head, '', ...(lines.length ? lines : ['No saved ads match. Run teardown_brand on a brand to add its ads to the index.']), '', '_Searched the saved index: 0 credits._'].join('\n');
  return { mode: r.mode, query: r.query, match: r.match, total: r.total, offset: r.offset, credits_used: 0, results, notices: r.notices, markdown };
}
