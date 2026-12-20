import type {
  Ad,
  AdAnalysis,
  AdWithAnalysis,
  BrandInfo,
  BrandSummary,
  CompareBrand,
  CompareResult,
  CompetitorSuggestion,
  DiffResult,
  DiscoverResult,
  EngineEmit,
  FetchAdsResult,
  Gap,
  Platform,
  PlatformStatus,
  TeardownResult,
  Timings,
  BrandProfiles,
  ProfileMatch,
  ProfileSearchResult, BriefResult } from '../../shared/types';
import { PLATFORMS } from '../../shared/types';
import {
  analyzableSample,
  balancedSample,
  buildCompareMarkdown,
  buildDiffMarkdown,
  buildTeardownMarkdown,
  byLongevity,
  computePlaybook,
  DAY_MS,
  displayNameFromInput,
  hasReadableContent,
  initials,
  NEW_AD_DAYS,
  normalizeDomain,
  slugifyBrand,
  withDaysRunning,
} from '../../shared/format';
import type { CompareInput, DiffInput, DiscoverInput, FetchAdsInput, PlaybookSynthesis, ProfileSearchInput, TeardownInput, BriefInput } from '../../shared/schemas';
import { GAPS_PROMPT_VERSION, GRID_MAX_ADS } from '../../shared/schemas';
import { isDemo, readConfig, type Env, type RuntimeConfig } from '../env';
import { claimLiveOp, UNKNOWN_CALLER, type Caller, type LiveClaim, type LiveOp, type QuotaError } from '../limits';
import { mapPool, nowIso, sha256Hex, sleep, SubrequestBudget, type BudgetTrim } from './concurrency';
import {
  createSnapshot,
  ensureBrand,
  getAnalysisCache,
  getBrandAds,
  getFetchScopes,
  getSnapshots,
  markMissingStopped,
  putAnalysisCache,
  putFetchScope,
  saveAdAnalysis,
  saveAdDetails,
  saveAdTranscript,
  saveAds,
  touchBrandFetched,
  touchBrandRefreshed,
  upsertBrand,
  type FetchScopeRow,
  type StoredAd,
  getBrandProfiles,
  putBrandProfiles,
} from './d1';
import {
  AiError,
  analyzeAd,
  buildGapsPrompt,
  planSearch,
  writeSavedBrief,
  PROMPT_VERSION,
  summarizeBrand,
  synthesizeGaps,
  synthesizePlaybook,
  platformMixRecord,
} from './ai';
import {
  discoveryCacheKey,
  planCacheKey,
  readDiscoveredProfiles,
  readDiscoveryCache,
  readPlannedSummary,
  resolveDiscoveryPlatforms,
  runDiscovery,
  writeDiscoveryCache,
  type DiscoveredProfile,
  type VerifiedActivity,
  type VerifyTarget,
} from './discovery';
import {
  fetchGoogleAdDetail,
  fetchHomepageText,
  fetchPageText,
  fetchPlatforms,
  fetchTiktokAdDetail,
  fetchTranscript,
  isInternalAdLink,
  landingKey,
  registrableDomain,
  searchGoogleAdvertisers,
  searchLinkedinCompanies,
  searchMetaPages,
  searchTiktokAdvertisers,
  TIKTOK_UNFILTERED_NOTICE,
  type PlatformFetchResult,
} from './scrapecreators';
import {
  buildDemoAds,
  demoCompetitorSuggestions,
  DEMO_DISCOVER_PHRASES,
  DEMO_GAPS,
  DEMO_MY_BRAND_SUMMARY,
  DEMO_NOTICE,
  demoAnalysisLatency,
  demoBrandInfo,
  demoCompareSet,
  demoPlaybook,
  demoStoppedAd,
  listDemoBrands,
  demoProfileSearch,
  resolveDemoBrand,
} from './demo';
import { trackBrandTool, whatsNew } from './tracking';
import type { TrackBrandInput, WhatsNewInput } from '../../shared/schemas';
import type { TrackResult, WhatsNewResult } from '../../shared/types';

export interface EngineOptions {
  /** Force demo fixtures for this call (UI toggle). */
  demo?: boolean;
}

export interface Engine {
  cfg: RuntimeConfig;
  briefSavedAds(input: BriefInput, opts?: EngineOptions): Promise<BriefResult>;
  searchProfiles(input: ProfileSearchInput, opts?: EngineOptions): Promise<ProfileSearchResult>;
  discoverCompetitors(input: DiscoverInput, opts?: EngineOptions): Promise<DiscoverResult>;
  /** Discovery with progress events (`discover_plan`, `discover_candidates`, `discover_checked`) for discover runs. */
  discoverCompetitorsStream(input: DiscoverInput, emit: EngineEmit, opts?: EngineOptions): Promise<DiscoverResult>;
  fetchBrandAds(input: FetchAdsInput, opts?: EngineOptions): Promise<FetchAdsResult>;
  teardownBrand(input: TeardownInput, opts?: EngineOptions): Promise<TeardownResult>;
  teardownBrandStream(input: TeardownInput, emit: EngineEmit, opts?: EngineOptions): Promise<TeardownResult>;
  compareCompetitors(input: CompareInput, opts?: EngineOptions): Promise<CompareResult>;
  compareCompetitorsStream(input: CompareInput, emit: EngineEmit, opts?: EngineOptions): Promise<CompareResult>;
  diffBrandAds(input: DiffInput, opts?: EngineOptions): Promise<DiffResult>;
  /** Cron: re-fetch one tracked brand's ad lists (no AI, no enrichment) and report what's new / stopped. */
  refreshTrackedBrand(row: TrackedBrandRow): Promise<TrackedRefreshResult>;
  /** track_brand: track / untrack a saved brand (D1 only; Demo Mode saves nothing). */
  trackBrand(input: TrackBrandInput, opts?: EngineOptions): Promise<TrackResult>;
  /** whats_new: new + stopped ads across tracked brands, from D1 (0 credits). */
  whatsNew(input: WhatsNewInput, opts?: EngineOptions): Promise<WhatsNewResult>;
}

/** A tracked brand as stored (see getTrackedBrands). */
export interface TrackedBrandRow {
  id: string;
  query: string;
  domain: string | null;
  display_name: string | null;
  profiles_json?: string | null;
}

/** What one tracked-brand refresh found. `new_ads` follows the "new this week" rule (see newAdSql in d1.ts). */
export interface TrackedRefreshResult {
  brand_id: string;
  name: string;
  status: 'refreshed' | 'skipped' | 'error';
  platforms: PlatformStatus[];
  new_ads: AdWithAnalysis[];
  stopped_ads: AdWithAnalysis[];
  message?: string;
}

/** A platform whose last check (same identity) found no ads is re-checked this often, not daily. */
const EMPTY_RECHECK_MS = 7 * DAY_MS;

export function resolveBrandInput(query: string): BrandInfo {
  const domain = normalizeDomain(query);
  const id = slugifyBrand(query);
  const display_name = displayNameFromInput(query);
  return { id, query: query.trim(), domain, display_name, initials: initials(display_name) };
}

/* ------------------------------------------------------------------ */
/* Subrequest planning                                                 */
/* ------------------------------------------------------------------ */

/**
 * Default per-request plan for external subrequests. Workers Free allows 50 per invocation; 48 leaves a little
 * room for the rare retry (a 5xx page retry or an AI JSON repair). Paid plans can raise SUBREQUEST_BUDGET.
 */
export const DEFAULT_SUBREQUEST_BUDGET = 48;
/** Per-platform ad limit used by teardown fetches. */
const TEARDOWN_FETCH_LIMIT = 30;
/** scrapecreators.ts paginates each platform at most twice. */
const MAX_PAGES_PER_PLATFORM = 2;
/** Nominal subrequest cost of each kind of call. */
const COST = {
  ai: 1, // one chat completion
  detail: 1, // one ad-library detail or transcript lookup
  page: 2, // one web page, allowing for a redirect hop
  homepage: 3, // apex then www fallback, allowing for a redirect
} as const;
/** Upper bounds for best-effort enrichment of the ads that still need a breakdown. */
// googleDetails: Google's list has no copy — each detail lookup (1 credit) is what gives a Search ad its text.
const ENRICH_CAPS = { transcripts: 5, tiktokDetails: 3, googleDetails: 6, landing: 4 } as const;
/** Ads kept, and breakdowns planned, even when the budget is tight. */
const MIN_ANALYZED = 3;

function readSubrequestBudget(env: Env): number {
  const raw = env.SUBREQUEST_BUDGET;
  const n = Number(raw);
  return raw != null && String(raw).trim() !== '' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_SUBREQUEST_BUDGET;
}

/** Ad-library calls one platform fetch can make (mirrors the pagination and lookups in scrapecreators.ts). */
/** Serialized-size budget for a teardown's ad list (run rows and events live in D1, 2 MB per row). */
const GRID_MAX_BYTES = 1_200_000;
const GRID_COPY_CHARS = 2500;
const GRID_TRANSCRIPT_CHARS = 8000;

/**
 * The ad list a run returns and stores: long copy and transcripts trimmed, and — if it still doesn't fit the
 * size budget — ads without a breakdown dropped from the end (least long-running first) until it does.
 */
function boundGrid(ads: AdWithAnalysis[]): AdWithAnalysis[] {
  const slim = ads.map((a) => ({
    ...a,
    copy: a.copy && a.copy.length > GRID_COPY_CHARS ? `${a.copy.slice(0, GRID_COPY_CHARS)}…` : a.copy,
    transcript: a.transcript && a.transcript.length > GRID_TRANSCRIPT_CHARS ? `${a.transcript.slice(0, GRID_TRANSCRIPT_CHARS)}…` : a.transcript,
  }));
  const enc = new TextEncoder();
  const size = (a: AdWithAnalysis) => enc.encode(JSON.stringify(a)).length;
  let total = slim.reduce((n, a) => n + size(a), 0);
  if (total <= GRID_MAX_BYTES) return slim;
  const out = slim.slice();
  for (let i = out.length - 1; i >= 0 && total > GRID_MAX_BYTES; i--) {
    if (out[i]!.analysis || out[i]!.analysis_state === 'queued') continue;
    total -= size(out[i]!);
    out.splice(i, 1);
  }
  return out;
}

/** Ads fetched per platform when checking a web-named competitor (one page). */
const VERIFY_FETCH_LIMIT = 20;
/** Competitors checked at once (each check runs its platforms in parallel). */
const VERIFY_CONCURRENCY = 4;


function platformFetchCost(platform: Platform, brand: BrandInfo, country: string): number {
  let n = MAX_PAGES_PER_PLATFORM;
  if (platform === 'google' && !brand.domain && !brand.profiles?.google) n += 1; // advertiser search before the ad list
  if (platform === 'tiktok' && country !== 'ALL' && country !== 'US') n += 1; // retry without region if the code is rejected
  return n;
}

/** Same eligibility check `fetchTranscript` applies, so transcript slots only go to videos it can actually read. */
function transcriptEligible(ad: Ad): boolean {
  if (ad.platform === 'meta') return ad.media_type === 'video';
  if (ad.platform === 'tiktok') return !!ad.media_url && /(tiktok\.com\/@|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(ad.media_url);
  if (ad.platform === 'google') return !!ad.media_url && /youtube\.com|youtu\.be/i.test(ad.media_url);
  return false;
}

function budgetNotice(trims: Set<BudgetTrim>): string | null {
  if (trims.size === 0) return null;
  const parts: string[] = [];
  if (trims.has('platforms')) parts.push('some platforms');
  if (trims.has('ads')) parts.push('some ad breakdowns');
  if (trims.has('enrichment')) parts.push('background reading (video transcripts, landing pages)');
  if (trims.has('synthesis')) parts.push('the written summary');
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]!;
  return `Part of this run was skipped to stay within its request limit: ${list}. Try fewer platforms or competitors at once for a fuller read.`;
}

/* ------------------------------------------------------------------ */
/* Input normalization                                                 */
/* ------------------------------------------------------------------ */

/** De-duplicated platform list in canonical order (meta, google, tiktok, linkedin). Empty → all four. */
export function resolvePlatforms(list?: readonly string[] | null): Platform[] {
  if (!list || list.length === 0) return [...PLATFORMS];
  const wanted = new Set(list.map((p) => String(p).trim().toLowerCase()));
  const out = PLATFORMS.filter((p) => wanted.has(p));
  return out.length ? out : [...PLATFORMS];
}

/** 'ALL' or an upper-case two-letter country code. */
export function normalizeCountry(country?: string | null): string {
  const c = (country ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : 'ALL';
}

/** Brand for a competitor: id from its domain (stable), display name — used for ad-library searches — from its real name. */
/** Attach the profiles picked for a brand: those platforms fetch by exact id; a picked Meta page is the page id. */
function withProfiles(brand: BrandInfo, profiles?: BrandProfiles | null): BrandInfo {
  const picked = Object.fromEntries(Object.entries(profiles ?? {}).filter(([, p]) => p && p.id && p.name)) as BrandProfiles;
  if (Object.keys(picked).length === 0) return brand;
  return { ...brand, profiles: picked, meta_page_id: picked.meta?.id ?? brand.meta_page_id };
}

function competitorBrand(c: CompetitorSuggestion): BrandInfo {
  const brand = resolveBrandInput(c.domain);
  const name = c.name?.trim();
  const out = name ? { ...brand, display_name: name, initials: initials(name) } : brand;
  return withProfiles(c.meta_page_id ? { ...out, meta_page_id: c.meta_page_id } : out, c.profiles);
}

function dedupeCompetitors(list: string[], profiles?: Record<string, BrandProfiles>): CompetitorSuggestion[] {
  const seen = new Set<string>();
  const out: CompetitorSuggestion[] = [];
  for (const raw of list) {
    const c = raw.trim();
    if (!c) continue;
    const domain = normalizeDomain(c) ?? slugifyBrand(c);
    if (seen.has(domain)) continue;
    seen.add(domain);
    const picked = profiles?.[raw] ?? profiles?.[c] ?? null;
    out.push({ name: displayNameFromInput(c), domain, reason: 'Provided by you', ...(picked ? { profiles: picked } : {}) });
    if (out.length >= 5) break;
  }
  return out;
}

/**
 * The identity a platform's saved scope must match: the picked profile ("google:AR…"), a known Meta page
 * ("meta:123"), or "auto" (looked up by domain / name). Rows saved before identities existed count as "auto",
 * or as their Meta page.
 */
function scopeIdentity(brand: BrandInfo, platform: Platform): string {
  const picked = brand.profiles?.[platform]?.id;
  if (picked) return `${platform}:${picked}`;
  if (platform === 'meta' && brand.meta_page_id) return `meta:${brand.meta_page_id}`;
  // "auto2": looked up by domain / name AND checked against the brand's website (identity.ts). Older "auto" scopes
  // could hold another advertiser's ads ("Modal" → "Moda Latina"), so they never satisfy a request again.
  return 'auto2';
}

function rowIdentity(row: FetchScopeRow): string {
  if (row.identity) return row.identity;
  return row.platform === 'meta' && row.meta_page_id ? `meta:${row.meta_page_id}` : 'auto';
}

/* ------------------------------------------------------------------ */
/* Cache plan: what's saved per platform + country, what to fetch      */
/* ------------------------------------------------------------------ */

interface CachedScope {
  platform: Platform;
  status: PlatformStatus;
  ads: StoredAd[];
  fetchedAt: number;
  regionUnfiltered: boolean;
}

interface ScopePlan {
  brand: BrandInfo;
  platforms: Platform[];
  country: string;
  limit: number;
  fresh: boolean;
  /** Redo saved breakdowns and the playbook too (paid AI). `fresh` alone only refetches ads: unchanged ads keep their breakdowns. */
  reanalyze?: boolean;
  /** Every saved ad for the brand, by id (used to keep saved breakdowns and transcripts on re-fetch). */
  stored: Map<string, StoredAd>;
  scopes: Map<Platform, FetchScopeRow>;
  cached: CachedScope[];
  needsFetch: Platform[];
  oldestCachedAt: number | null;
}

/**
 * `caller` decides which limits a live call counts against (see src/worker/limits.ts): pass the request's caller
 * from API/MCP routes, the stored one from runs, SYSTEM_CALLER from the cron. Omitted = one shared public bucket.
 */
export function createEngine(env: Env, caller: Caller = UNKNOWN_CALLER): Engine {
  const cfg = readConfig(env);
  const db = env.DB;
  /** One subrequest pool per engine — the API and MCP create one engine per incoming request. */
  const rootBudget = new SubrequestBudget(readSubrequestBudget(env));

  /** Run a D1 operation without letting a missing/broken database break the request. Details go to the log only. */
  async function safeDb<T>(fn: () => Promise<T>, fallback: T, notices?: string[]): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      console.error('[xrayads] D1 operation failed', err);
      if (notices) pushOnce(notices, SAVED_RESULTS_UNAVAILABLE);
      return fallback;
    }
  }

  /*
   * Cost guardrail (src/worker/limits.ts): per-IP and global daily caps, recorded in D1 for every live operation.
   * A request is claimed lazily — only when it is about to make its first paid call (ad-library fetch, AI call,
   * homepage read) — and at most once per engine; the first claim's kind sets its weight. Demo runs and fully
   * saved results never count. If D1 is unavailable the guardrail never blocks.
   */
  let quotaClaim: Promise<LiveClaim> | null = null;
  function ensureQuota(op: LiveOp): Promise<LiveClaim> {
    if (!quotaClaim) quotaClaim = claimLiveOp(env, caller, op);
    return quotaClaim;
  }

  /** Read saved fetches for (brand, country) and decide, per platform, whether to reuse them or fetch. D1 only. */
  async function planScopes(brand: BrandInfo, platforms: Platform[], country: string, limit: number, fresh: boolean, notices: string[]): Promise<ScopePlan> {
    const nowMs = Date.now();
    const nowStr = new Date(nowMs).toISOString();
    await safeDb(() => upsertBrand(db, brand), undefined, notices);
    const [scopeRows, storedList] = await Promise.all([
      safeDb(() => getFetchScopes(db, brand.id, country), [] as FetchScopeRow[], notices),
      safeDb(() => getBrandAds(db, brand.id, nowStr), [] as StoredAd[], notices),
    ]);
    const stored = new Map(storedList.map((a) => [a.id, a]));
    const scopes = new Map(scopeRows.map((r) => [r.platform, r]));
    const ttlMs = cfg.cacheTtlHours * 3_600_000;
    const cached: CachedScope[] = [];
    const needsFetch: Platform[] = [];

    for (const platform of platforms) {
      const row = scopes.get(platform);
      if (fresh || !row) {
        needsFetch.push(platform);
        continue;
      }
      const fetchedAt = Date.parse(row.fetched_at);
      const ids = parseIdList(row.ad_ids_json);
      // A list as long as its limit may have been cut short; it only satisfies requests for that many ads or fewer.
      const complete = row.ad_limit == null || ids.length < row.ad_limit;
      // A scope fetched by name never satisfies a request for a picked profile or page (and vice versa).
      const identityOk = rowIdentity(row) === scopeIdentity(brand, platform);
      const usable = Number.isFinite(fetchedAt) && nowMs - fetchedAt < ttlMs && (complete || (row.ad_limit ?? 0) >= limit) && identityOk;
      const wantIds = ids.slice(0, limit);
      const ads = usable ? wantIds.map((id) => stored.get(id)).filter((a): a is StoredAd => Boolean(a)) : [];
      if (!usable || ads.length < wantIds.length) {
        needsFetch.push(platform);
        continue;
      }
      cached.push({
        platform,
        ads,
        fetchedAt,
        regionUnfiltered: row.region_unfiltered === 1,
        status: {
          platform,
          status: ads.length ? 'ok' : 'empty',
          ads: ads.length,
          latency_ms: 0,
          message: ads.length ? 'from saved results' : (row.message ?? undefined),
        },
      });
    }
    const oldestCachedAt = cached.length ? Math.min(...cached.map((c) => c.fetchedAt)) : null;
    return { brand, platforms, country, limit, fresh, stored, scopes, cached, needsFetch, oldestCachedAt };
  }

  /**
   * Fetch the platforms the plan couldn't serve from saved results, within the budget (keeping `reserve` units
   * for later steps), persist them, and return every requested platform's status plus the merged ad list.
   */
  async function runScopeFetch(
    plan: ScopePlan,
    budget: SubrequestBudget,
    opts: { reserve: number; nowStr: string; notices: string[]; emit?: EngineEmit },
  ): Promise<{ statuses: PlatformStatus[]; ads: AdWithAnalysis[] }> {
    const emit: EngineEmit = opts.emit ?? (() => {});
    const { brand, country, limit } = plan;
    const reanalyze = plan.reanalyze === true;
    const nowStr = opts.nowStr;

    for (const c of plan.cached) await emit({ type: 'platform', status: c.status });

    // Platforms in priority order; keep `reserve` for analysis unless nothing at all would be fetched otherwise.
    const toFetch: Platform[] = [];
    const skipped: PlatformStatus[] = [];
    let room = budget.remaining - opts.reserve;
    for (const platform of plan.needsFetch) {
      const cost = platformFetchCost(platform, brand, country);
      const onlyChance = toFetch.length === 0 && plan.cached.length === 0 && cost <= budget.remaining;
      if (cost <= room || onlyChance) {
        budget.take(cost);
        room -= cost;
        toFetch.push(platform);
      } else {
        skipped.push({ platform, status: 'skipped', ads: 0, latency_ms: 0, message: 'Skipped this time to stay within the request limit' });
      }
    }
    if (skipped.length) budget.trim('platforms');
    for (const s of skipped) await emit({ type: 'platform', status: s });

    let results: PlatformFetchResult[] = [];
    if (toFetch.length) {
      await emit({
        type: 'stage',
        stage: 'fetching',
        message: toFetch.length === 1 ? 'Fetching 1 ad library…' : `Fetching ${toFetch.length} ad libraries in parallel…`,
      });
      const apiKey = env.SCRAPECREATORS_API_KEY!;
      results = await Promise.all(
        toFetch.map(async (platform): Promise<PlatformFetchResult> => {
          const res = await fetchPlatforms(cfg, apiKey, { brand, platforms: [platform], country, limit });
          const r = res[0] ?? { platform, status: 'error' as const, ads: [], latency_ms: 0, message: 'no result' };
          await emit({ type: 'platform', status: toPlatformStatus(r) });
          return r;
        }),
      );
    }

    // Fetched ads keep saved breakdowns, transcripts and enriched fields unless this run re-analyzes.
    const fetchedAds: AdWithAnalysis[] = [];
    const seen = new Set<string>();
    for (const r of results) {
      for (const ad of r.ads) {
        if (seen.has(ad.id)) continue;
        seen.add(ad.id);
        fetchedAds.push(withDaysRunning(mergeStored(ad, plan.stored.get(ad.id), !plan.reanalyze), nowStr));
      }
    }

    const refreshed = results.filter((r) => r.status === 'ok' || r.status === 'empty');
    if (fetchedAds.length || refreshed.length) {
      await safeDb(
        async () => {
          await saveAds(db, brand.id, fetchedAds, nowStr);
          for (const r of refreshed) {
            const ids = uniqueIds(r.ads.map((a) => a.id));
            const prev = plan.scopes.get(r.platform);
            // A list the identity check trimmed may be missing the brand's ads past the page: it never retires ads.
            const filtered = r.identity_filtered === true;
            // Only a platform that answered in this run, with a list shorter than the limit (so nothing was cut off),
            // can prove an ad stopped. A single-country list only retires ads that list previously returned.
            // Retiring ads needs the same identity as the previous fetch: switching to another picked profile (or
            // between picked and automatic) is a different advertiser, not proof its earlier ads stopped.
            const sameIdentity = !prev || rowIdentity(prev) === scopeIdentity(brand, r.platform);
            // `truncated`: the upstream had another page past the page cap, so the list is incomplete however short.
            if (ids.length < limit && sameIdentity && !filtered && !r.truncated) {
              const onlyIds = country === 'ALL' && !prev ? undefined : prev ? parseIdList(prev.ad_ids_json) : [];
              await markMissingStopped(db, brand.id, r.platform, ids, nowStr, onlyIds);
            }
            await putFetchScope(db, {
              brand_id: brand.id,
              platform: r.platform,
              country,
              fetched_at: nowStr,
              status: r.status === 'ok' ? 'ok' : 'empty',
              message: r.message ?? null,
              region_unfiltered: r.region_unfiltered ? 1 : 0,
              ad_ids_json: JSON.stringify(ids),
              ad_limit: limit,
              meta_page_id: r.platform === 'meta' ? (brand.meta_page_id ?? null) : null,
              identity: scopeIdentity(brand, r.platform),
            });
          }
          if (refreshed.length) {
            // The snapshot keeps the previous ids for platforms not refreshed this run, so diffs only see real changes.
            const refreshedPlatforms = new Set<string>(refreshed.map((r) => r.platform));
            const [prevSnap] = await getSnapshots(db, brand.id, 1, country);
            const carried = prevSnap ? parseIdList(prevSnap.ad_ids_json) : plan.cached.flatMap((c) => c.ads.map((a) => a.id));
            const ids = uniqueIds([...carried.filter((id) => !refreshedPlatforms.has(platformOfId(id))), ...refreshed.flatMap((r) => r.ads.map((a) => a.id))]);
            await createSnapshot(db, brand.id, nowStr, ids, country);
            await touchBrandFetched(db, brand.id, nowStr);
          }
        },
        undefined,
        opts.notices,
      );
    }

    if ((results.some((r) => r.region_unfiltered) || plan.cached.some((c) => c.regionUnfiltered)) && !opts.notices.includes(TIKTOK_UNFILTERED_NOTICE)) {
      opts.notices.push(TIKTOK_UNFILTERED_NOTICE);
    }

    const byPlatform = new Map<Platform, PlatformStatus>();
    for (const c of plan.cached) byPlatform.set(c.platform, c.status);
    for (const r of results) byPlatform.set(r.platform, toPlatformStatus(r));
    for (const s of skipped) byPlatform.set(s.platform, s);
    const statuses = plan.platforms.map((p) => byPlatform.get(p)).filter((s): s is PlatformStatus => Boolean(s));

    const cachedAds: AdWithAnalysis[] = plan.cached.flatMap((c) =>
      c.ads.map((a) => ({ ...a, analysis: reanalyze ? null : a.analysis, analysis_latency_ms: reanalyze ? null : a.analysis_latency_ms })),
    );
    const ads = uniqueById([...cachedAds, ...fetchedAds]);
    return { statuses, ads };
  }

  /* ================================================================ */
  /* discover_competitors                                              */
  /* ================================================================ */

  function demoDiscover(myDomain: string): DiscoverResult {
    return {
      mode: 'demo',
      my_domain: myDomain,
      brand_summary: DEMO_MY_BRAND_SUMMARY,
      competitors: demoCompetitorSuggestions(),
      timings: { total_ms: 420, model: 'demo-fixture' },
      notices: [DEMO_NOTICE, 'The brand summary and competitors are sample data.'],
      phrases: DEMO_DISCOVER_PHRASES,
      country: 'ALL',
      platforms: ['meta', 'linkedin'],
      checked_at: nowIso(),
    };
  }

  interface BrandContext {
    brand_summary: BrandSummary;
    competitors: CompetitorSuggestion[];
    notices: string[];
    phrases?: string[];
    country?: string;
    platforms?: Platform[];
  }

  const summaryKey = (domain: string) => `summary:${domain}:${cfg.model}:${PROMPT_VERSION}`;

  /** Saved brand summary within the cache window (D1 only). Used by compare when competitors are given. */
  async function readCachedSummary(input: string, fresh: boolean, notices: string[]): Promise<BrandContext | null> {
    if (fresh) return null;
    // The discovery planner already summarized this brand (grounded in its homepage) — reuse it.
    const planned = await safeDb(() => readPlannedSummary(db, cfg, input), null, notices);
    if (planned) return { brand_summary: planned, competitors: [], notices: [] };
    const ownDomain = normalizeDomain(input);
    if (!ownDomain) return null;
    const ttlMs = cfg.cacheTtlHours * 3_600_000;
    const summary = await safeDb(() => getAnalysisCache<{ brand_summary: BrandSummary }>(db, summaryKey(ownDomain)), null, notices);
    return summary && Date.now() - Date.parse(summary.created_at) < ttlMs && summary.result?.brand_summary
      ? { brand_summary: summary.result.brand_summary, competitors: [], notices: [] }
      : null;
  }

  /** Homepage + AI brand summary (compare with explicit competitors). Paid: reserve from the budget first. */
  async function computeSummary(input: string, budget: SubrequestBudget, fresh: boolean): Promise<BrandContext> {
    if (!fresh) {
      const planned = await safeDb(() => readPlannedSummary(db, cfg, input), null);
      if (planned) return { brand_summary: planned, competitors: [], notices: [] };
    }
    const ownDomain = normalizeDomain(input);
    if (!ownDomain) {
      // A niche description: the search planner summarizes it without a homepage.
      budget.take(COST.ai);
      const res = await planSearch(cfg, cfg.aiKey!, input, null);
      await safeDb(() => putAnalysisCache(db, planCacheKey(cfg, input), res.latency_ms, res.data, null, nowIso()), undefined);
      return { brand_summary: res.data.brand_summary, competitors: [], notices: [] };
    }
    budget.take(COST.homepage + COST.ai);
    const homepage = await fetchHomepageText(ownDomain, 3);
    const notices: string[] = [];
    if (!homepage) notices.push(`Could not read ${ownDomain} — the summary was inferred from the domain name only.`);
    const s = await summarizeBrand(cfg, cfg.aiKey!, ownDomain, homepage);
    // Only remember answers grounded in the homepage: a failed read may be transient.
    if (homepage) await safeDb(() => putAnalysisCache(db, summaryKey(ownDomain), s.latency_ms, { brand_summary: s.summary }, null, nowIso()), undefined);
    return { brand_summary: s.summary, competitors: [], notices };
  }

  /** Auto-compare takes direct matches only, at most five; if nothing was classified direct, the top five. */
  /** Auto-compare picks: direct competitors seen advertising (up to 5); direct ones without ads only if none were. */
  function pickAutoCompetitors(list: CompetitorSuggestion[]): CompetitorSuggestion[] {
    const directs = list.filter((c) => c.match === 'direct');
    const advertising = directs.filter((c) => !c.activity || c.activity === 'observed');
    return (advertising.length ? advertising : directs).slice(0, 5);
  }

  /**
   * Identity map (domain → name + Meta page id) for the competitors a compare was asked for. Prefers the exact
   * discovery run the candidates were picked from; falls back to the profiles cache for that input + country +
   * platforms (API/MCP flows that pass bare domains).
   */
  async function loadCompetitorProfiles(input: CompareInput): Promise<Map<string, DiscoveredProfile>> {
    if (input.discovery_run_id) {
      try {
        const row = await db
          .prepare('SELECT kind, status, result_json FROM runs WHERE id = ?')
          .bind(input.discovery_run_id)
          .first<{ kind: string; status: string; result_json: string | null }>();
        if (row && row.kind === 'discover' && row.status === 'done' && row.result_json) {
          const res = JSON.parse(row.result_json) as DiscoverResult;
          if (res.my_domain === input.my_domain) {
            const map = new Map<string, DiscoveredProfile>();
            for (const c of res.competitors ?? []) map.set(c.domain, { name: c.name, meta_page_id: c.meta_page_id ?? null });
            return map;
          }
        }
      } catch (err) {
        console.error('[xrayads] could not read discovery run profiles', err);
      }
    }
    return readDiscoveredProfiles(db, input.my_domain, normalizeCountry(input.country), cfg.cacheTtlHours);
  }

  /**
   * Live-ad check for competitors named on the web. Google is looked up by domain (an exact identity); LinkedIn
   * and Meta are looked up by name, and an ad only counts when its landing domain or advertiser name matches the
   * competitor — so "Modal" never borrows another company's ads. Read-only: nothing is saved to the ad store
   * (a mismatched lookup must never contaminate a later teardown).
   */
  async function verifyAdvertisers(
    targets: VerifyTarget[],
    platforms: Platform[],
    country: string,
    budget: SubrequestBudget,
    /** Called as each competitor's check finishes (discover runs stream it); never fails the check. */
    onChecked?: (domain: string, activity: VerifiedActivity) => void | Promise<void>,
  ): Promise<Map<string, VerifiedActivity>> {
    const out = new Map<string, VerifiedActivity>();
    const scKey = env.SCRAPECREATORS_API_KEY!;
    const nowStr = nowIso();
    const ordered = (['google', 'linkedin', 'meta'] as Platform[]).filter((p) => platforms.includes(p));
    await mapPool(targets, VERIFY_CONCURRENCY, async (t) => {
      const brand: BrandInfo = { id: slugifyBrand(t.domain), query: t.domain, domain: t.domain, display_name: t.name, initials: initials(t.name) };
      let answered = 0;
      const matched: Ad[] = [];
      await Promise.all(
        ordered.map(async (platform) => {
          // Each page can be retried once (scGet), so reserve two subrequests per page.
          const cost = platformFetchCost(platform, brand, country) * 2;
          if (budget.take(cost) < cost) return;
          try {
            const [r] = await fetchPlatforms(cfg, scKey, { brand, platforms: [platform], country, limit: VERIFY_FETCH_LIMIT });
            if (!r || (r.status !== 'ok' && r.status !== 'empty')) return;
            // The fetchers already kept only the brand's own advertiser (identity.ts); an empty list produced by
            // that check means "couldn't tell which advertiser is theirs", not "no ads" — leave it unverified.
            if (r.ads.length === 0 && r.identity_filtered) return;
            answered++;
            for (const ad of r.ads) matched.push(withDaysRunning(ad, nowStr));
          } catch (err) {
            console.error('[xrayads] competitor ad check failed', platform, t.domain, err);
          }
        }),
      );
      // Every verified ad joins the index (searchable, and a later audit of this competitor starts from it). Ads only:
      // no fetch scope is written, because a capped verification list must never pass for full coverage.
      if (matched.length) {
        await safeDb(async () => {
          await ensureBrand(db, brand);
          await saveAds(db, brand.id, uniqueById(matched), nowStr);
        }, undefined);
      }
      const active = matched.filter((a) => a.status === 'active').sort(byLongevity);
      // "No ads" only when every platform asked for answered; a skipped or failed check leaves it unverified.
      const status: VerifiedActivity['status'] = active.length > 0 ? 'observed' : answered === ordered.length && ordered.length > 0 ? 'none' : 'unverified';
      const longest = active.find((a) => a.days_running != null) ?? null;
      out.set(t.domain, {
        status,
        platforms: [...new Set(active.map((a) => a.platform))].sort(),
        ads_found: active.length,
        longest_days: longest?.days_running ?? null,
        longest_started_at: longest?.started_at ?? null,
        samples: active.slice(0, 2).map((a) => ({
          id: a.id,
          platform: a.platform,
          excerpt: (a.headline || a.copy || '').replace(/\s+/g, ' ').trim().slice(0, 200),
          started_at: a.started_at,
          url: a.ad_library_url,
        })),
      });
      if (onChecked) {
        try {
          await onChecked(t.domain, out.get(t.domain)!);
        } catch (err) {
          console.error('[xrayads] competitor ad check progress failed', t.domain, err);
        }
      }
    });
    return out;
  }

  function discoverCompetitors(input: DiscoverInput, opts?: EngineOptions): Promise<DiscoverResult> {
    return discoverCompetitorsStream(input, () => {}, opts);
  }

  async function discoverCompetitorsStream(input: DiscoverInput, emit: EngineEmit, opts?: EngineOptions): Promise<DiscoverResult> {
    if (isDemo(cfg, opts?.demo)) {
      // Demo runs stream the same shape as live ones: the plan, then the advertisers, then the result.
      const demo = demoDiscover(input.domain_or_niche);
      await emit({ type: 'discover_plan', brand_summary: demo.brand_summary, phrases: demo.phrases ?? [], web_search: false, ad_search: true });
      await sleep(250 * cfg.demoLatency);
      await emit({
        type: 'discover_candidates',
        source: 'ads',
        competitors: demo.competitors.map((c) => ({
          name: c.name,
          domain: c.domain,
          domain_known: c.evidence?.domain_known ?? true,
          match: c.match ?? 'unclassified',
          found_via: ['ads' as const],
          activity: 'observed' as const,
          evidence: c.evidence ? { platforms: c.evidence.platforms, ads_found: c.evidence.ads_found, longest_days: c.evidence.longest_days, phrases: c.evidence.phrases.length } : undefined,
        })),
      });
      await sleep(150 * cfg.demoLatency);
      return demo;
    }
    const started = Date.now();
    const notices: string[] = [];
    const country = normalizeCountry(input.country);
    const platforms = resolveDiscoveryPlatforms(input.platforms);
    if (platforms.length === 0) {
      return {
        mode: 'live',
        my_domain: input.domain_or_niche,
        brand_summary: { product: input.domain_or_niche, target_buyer: 'Not determined', value_prop: 'Not determined' },
        competitors: [],
        timings: { total_ms: Date.now() - started, model: cfg.model },
        notices: ['Discovery uses the Meta, Google and LinkedIn ad libraries — enable at least one of them, or add competitors by domain.'],
        phrases: [],
        country,
        platforms,
        checked_at: nowIso(),
      };
    }
    const key = discoveryCacheKey(cfg, input.domain_or_niche, country, platforms);
    if (!input.fresh) {
      const cached = await safeDb(() => readDiscoveryCache(db, key, cfg.cacheTtlHours), null, notices);
      if (cached) return { ...cached, timings: { ...cached.timings, total_ms: Date.now() - started }, notices: [...notices, ...(cached.notices ?? [])] };
    }
    // Over a cap: say so (API 429 / run error) rather than passing sample data off as this brand's competitors.
    const quota = await ensureQuota('discover');
    if (!quota.allowed) throw quota.error;
    const budget = rootBudget.carve(rootBudget.remaining);
    try {
      const out = await runDiscovery(input.domain_or_niche, {
        cfg,
        db,
        aiKey: cfg.aiKey!,
        scKey: env.SCRAPECREATORS_API_KEY!,
        budget,
        fresh: Boolean(input.fresh),
        country,
        platforms,
        verify: (targets, verifyPlatforms, onChecked) => verifyAdvertisers(targets, verifyPlatforms, country, budget, onChecked),
        emit,
      });
      const result: DiscoverResult = {
        mode: 'live',
        my_domain: input.domain_or_niche,
        brand_summary: out.brand_summary,
        competitors: out.competitors,
        timings: { total_ms: Date.now() - started, model: cfg.model },
        notices: [...notices, ...out.notices],
        phrases: out.phrases,
        country,
        platforms,
        checked_at: nowIso(),
      };
      // A run with failed or skipped searches is never cached: the next attempt should retry, not serve a gap.
      if (!out.degraded) await safeDb(() => writeDiscoveryCache(db, key, result), undefined);
      return result;
    } finally {
      budget.close();
    }
  }

  /* ================================================================ */
  /* fetch_brand_ads                                                   */
  /* ================================================================ */

  function demoFetchAds(input: FetchAdsInput): FetchAdsResult {
    const now = Date.now();
    const { def, matched } = resolveDemoBrand(input.brand_or_domain);
    const platforms = resolvePlatforms(input.platforms);
    const brand = demoBrandInfo(def);
    const all = buildDemoAds(def, now).filter((a) => platforms.includes(a.platform));
    const ads = all.slice(0, (input.limit ?? 25) * platforms.length).map(stripAnalysis);
    const notices = [DEMO_NOTICE];
    if (!matched) notices.push(demoStandInNotice(input.brand_or_domain, def.name));
    return {
      mode: 'demo',
      brand,
      fetched_at: new Date(now).toISOString(),
      cache: { hit: false, age_seconds: null, ttl_hours: cfg.cacheTtlHours },
      platforms: platforms.map((p) => demoPlatformStatus(p, all.filter((a) => a.platform === p).length)),
      ads,
      total_ads: ads.length,
      notices,
    };
  }

  async function fetchBrandAds(input: FetchAdsInput, opts?: EngineOptions): Promise<FetchAdsResult> {
    if (isDemo(cfg, opts?.demo)) return demoFetchAds(input);

    const now = Date.now();
    const nowStr = new Date(now).toISOString();
    const notices: string[] = [];
    const brand = resolveBrandInput(input.brand_or_domain);
    const plan = await planScopes(brand, resolvePlatforms(input.platforms), normalizeCountry(input.country), input.limit ?? 25, Boolean(input.fresh), notices);

    if (plan.needsFetch.length > 0) {
      const quota = await ensureQuota('ads');
      if (!quota.allowed) throw quota.error;
    }

    const budget = rootBudget.carve(rootBudget.remaining);
    try {
      const { statuses, ads } = await runScopeFetch(plan, budget, { reserve: 0, nowStr, notices });
      notices.push(...coverageNotices(statuses));
      const bn = budgetNotice(budget.trims);
      if (bn) notices.push(bn);
      const cacheHit = plan.needsFetch.length === 0;
      const sorted = ads.sort(byLongevity);
      return {
        mode: 'live',
        brand,
        fetched_at: cacheHit && plan.oldestCachedAt != null ? new Date(plan.oldestCachedAt).toISOString() : nowStr,
        cache: { hit: cacheHit, age_seconds: ageSecondsSince(plan.oldestCachedAt, now), ttl_hours: cfg.cacheTtlHours },
        platforms: statuses,
        ads: sorted,
        total_ads: sorted.length,
        notices,
      };
    } finally {
      budget.close();
    }
  }

  /* ================================================================ */
  /* teardown_brand                                                    */
  /* ================================================================ */

  async function teardownBrand(input: TeardownInput, opts?: EngineOptions): Promise<TeardownResult> {
    return teardownBrandStream(input, () => {}, opts);
  }

  async function teardownBrandStream(input: TeardownInput, emit: EngineEmit, opts?: EngineOptions): Promise<TeardownResult> {
    if (isDemo(cfg, opts?.demo)) return demoTeardownStream(input, emit);
    const notices: string[] = [];
    const baseBrand = resolveBrandInput(input.brand_or_domain);
    // Explicit picks win (and are remembered for next time, empty clears them); otherwise reuse the brand's saved picks.
    let picked = input.profiles;
    if (picked !== undefined) {
      // The brand row may not exist yet (first run of this brand): create it so the picks are kept.
      await safeDb(async () => {
        await upsertBrand(db, baseBrand);
        await putBrandProfiles(db, baseBrand.id, picked ?? null);
      }, undefined);
    } else {
      picked = (await safeDb(() => getBrandProfiles(db, baseBrand.id), null)) ?? undefined;
    }
    const brand = withProfiles(baseBrand, picked);
    const plan = await planScopes(brand, resolvePlatforms(input.platforms), normalizeCountry(input.country), TEARDOWN_FETCH_LIMIT, Boolean(input.fresh), notices);
    plan.reanalyze = input.reanalyze === true;
    if (plan.needsFetch.length > 0) {
      const quota = await ensureQuota('teardown');
      if (!quota.allowed) throw quota.error;
    }
    const budget = rootBudget.carve(rootBudget.remaining);
    try {
      return await liveTeardownStream(input, emit, { plan, budget, nested: false, notices });
    } finally {
      budget.close();
    }
  }

  async function demoTeardownStream(input: TeardownInput, emit: EngineEmit, opts?: { brandOverride?: string; extraNotices?: string[] }): Promise<TeardownResult> {
    const t0 = Date.now();
    const now = t0;
    const { def, matched } = resolveDemoBrand(opts?.brandOverride ?? input.brand_or_domain);
    const brand = demoBrandInfo(def);
    const platforms = resolvePlatforms(input.platforms);
    const maxAds = input.max_ads ?? 24;
    const notices = [DEMO_NOTICE];
    if (!matched) notices.push(demoStandInNotice(input.brand_or_domain, def.name));
    if (opts?.extraNotices?.length) notices.push(...opts.extraNotices);

    await emit({ type: 'stage', stage: 'cache_check', message: 'Checking the index…' });
    await sleep(60 * cfg.demoLatency);
    await emit({ type: 'cache', hit: false, age_seconds: null });
    await emit({ type: 'stage', stage: 'fetching', message: `Fetching ${platforms.length} ad libraries in parallel…` });

    const allAds = buildDemoAds(def, now).filter((a) => platforms.includes(a.platform));
    const fetchStart = Date.now();
    const platformStatuses: PlatformStatus[] = [];
    await Promise.all(
      platforms.map(async (p, i) => {
        const latency = 180 + i * 70 + (p.length % 5) * 23;
        await sleep(latency * cfg.demoLatency);
        const status = demoPlatformStatus(p, allAds.filter((a) => a.platform === p).length, latency);
        platformStatuses.push(status);
        await emit({ type: 'platform', status });
      }),
    );
    platformStatuses.sort((a, b) => platforms.indexOf(a.platform) - platforms.indexOf(b.platform));
    const fetch_ms = Date.now() - fetchStart;

    // Keep the fixture analyses for the simulated AI pass; cards are emitted without them first. Fixtures are
    // free, so every returned ad gets its breakdown (the live path analyzes a balanced sample).
    const sample = balancedSample(allAds, maxAds);
    const topAdsFull: AdWithAnalysis[] = (input.include_all_ads ? allAds.slice(0, GRID_MAX_ADS) : sample).slice().sort(byLongevity);
    const topAds: AdWithAnalysis[] = topAdsFull.map(stripAnalysis);
    // Cards go out without analyses; each analysis arrives later as its own event (the fixture analyses stay server-side).
    await emit({ type: 'ads', ads: topAdsFull.map((a) => ({ ...a, analysis: null, analysis_latency_ms: null, analysis_state: 'queued' as const })) });
    notices.push(...coverageNotices(platformStatuses));

    await emit({ type: 'stage', stage: 'analyzing', message: `Analyzing ${topAds.length} ads in parallel (${Math.min(cfg.concurrency, topAds.length)} workers)…` });
    const analyzeStart = Date.now();
    let done = 0;
    const analyzed = await mapPool(topAdsFull, cfg.concurrency, async (ad) => {
      const latency = demoAnalysisLatency(ad.id);
      await sleep(latency * cfg.demoLatency);
      const analysis = ad.analysis!;
      done++;
      await emit({ type: 'analysis', ad_id: ad.id, analysis, latency_ms: latency, cached: false });
      if (done === Math.min(8, topAds.length)) await emit({ type: 'stage', stage: 'analyzing', message: `${done} of ${topAds.length} ads analyzed…` });
      return { ...ad, analysis, analysis_latency_ms: latency, analysis_cached: false, analysis_state: 'ready' as const } satisfies AdWithAnalysis;
    });
    const analyze_ms = Date.now() - analyzeStart;

    await emit({ type: 'stage', stage: 'synthesizing', message: 'Synthesizing the competitor playbook…' });
    const synthStart = Date.now();
    await sleep(320 * cfg.demoLatency);
    const synthesis_ms = Date.now() - synthStart;
    const playbook = demoPlaybook(def, analyzed, allAds);
    await emit({ type: 'playbook', playbook, latency_ms: synthesis_ms });

    const result: TeardownResult = {
      mode: 'demo',
      brand,
      fetched_at: new Date(now).toISOString(),
      cache: { hit: false, age_seconds: null, ttl_hours: cfg.cacheTtlHours },
      platforms: platformStatuses,
      ads: analyzed,
      total_ads: allAds.length,
      playbook,
      timings: {
        fetch_ms,
        analyze_ms,
        total_ms: Date.now() - t0,
        analysis_calls: analyzed.length,
        analysis_cached: 0,
        parallel_workers: Math.min(cfg.concurrency, analyzed.length),
        model: 'demo-fixture',
        synthesis_ms,
      },
      markdown: '',
      notices,
    };
    result.markdown = buildTeardownMarkdown(result);
    await emit({ type: 'stage', stage: 'done', message: 'Teardown complete.' });
    await emit({ type: 'done', result });
    return result;
  }

  interface TeardownCtx {
    plan: ScopePlan;
    budget: SubrequestBudget;
    /** Inside a compare: the compare reports budget trims once for the whole run. */
    nested: boolean;
    notices?: string[];
    concurrency?: number;
  }

  async function liveTeardownStream(input: TeardownInput, emit: EngineEmit, ctx: TeardownCtx): Promise<TeardownResult> {
    const t0 = Date.now();
    const nowStr = new Date(t0).toISOString();
    const { plan, budget } = ctx;
    const brand = plan.brand;
    const platforms = plan.platforms;
    const maxAds = input.max_ads ?? 24;
    // Only an explicit re-analyze redoes saved breakdowns and the playbook; a refetch analyzes just the new ads.
    const fresh = plan.reanalyze === true;
    const notices: string[] = [...(ctx.notices ?? [])];
    const apiKey = env.SCRAPECREATORS_API_KEY!;
    const aiKey = cfg.aiKey!;
    const concurrency = Math.max(1, ctx.concurrency ?? cfg.concurrency);

    await emit({ type: 'stage', stage: 'cache_check', message: 'Checking the index…' });
    const cacheHit = plan.needsFetch.length === 0;
    const ageSeconds = ageSecondsSince(plan.oldestCachedAt, t0);
    await emit({ type: 'cache', hit: cacheHit, age_seconds: ageSeconds });

    const fetchStart = Date.now();
    // Keep room for a minimal analysis pass (a few breakdowns + the playbook) when planning platform fetches.
    const { statuses: platformStatuses, ads: allAds } = await runScopeFetch(plan, budget, {
      reserve: Math.min(maxAds, MIN_ANALYZED) * COST.ai + COST.ai,
      nowStr,
      notices,
      emit,
    });
    const fetch_ms = Date.now() - fetchStart;
    notices.push(...coverageNotices(platformStatuses));

    const ranked = allAds.slice().sort(byLongevity);
    // A saved breakdown of an ad with nothing to read is the model guessing from the format alone ("No clear hook",
    // "Not stated"): drop it, so it's neither shown nor fed to the playbook.
    for (const ad of ranked) {
      if (ad.analysis && !hasReadableContent(ad)) {
        ad.analysis = null;
        ad.analysis_latency_ms = null;
      }
    }
    const needsBreakdown = (ad: AdWithAnalysis) => fresh || !ad.analysis;
    // Ads with nothing to read yet that this run's enrichment can fill: a Google image or Search ad's detail page
    // (the text read from its preview), a TikTok ad's detail page (its copy), a video's transcript. Only as many per
    // kind as enrichment reads in one run (ENRICH_CAPS), active and longest-running first; the rest stay unanalyzed.
    const enrichable = new Set<AdWithAnalysis>();
    const enrichRoom = { google: ENRICH_CAPS.googleDetails, tiktok: ENRICH_CAPS.tiktokDetails, transcript: ENRICH_CAPS.transcripts };
    for (const ad of [...ranked.filter((a) => a.status === 'active'), ...ranked.filter((a) => a.status !== 'active')]) {
      if (hasReadableContent(ad)) continue;
      const kinds: (keyof typeof enrichRoom)[] = [];
      if (ad.platform === 'google' && ad.ad_library_url && ad.media_type !== 'video' && (ad.media_url || ad.thumbnail_url)) kinds.push('google');
      if (ad.platform === 'tiktok') kinds.push('tiktok');
      if (transcriptEligible(ad)) kinds.push('transcript');
      const kind = kinds.find((k) => enrichRoom[k] > 0);
      if (kind) {
        enrichRoom[kind]--;
        enrichable.add(ad);
      }
    }
    const worthAnalyzing = (ad: AdWithAnalysis) => hasReadableContent(ad) || enrichable.has(ad);
    // The analyzed sample: max_ads ads worth a breakdown, spread across platforms (active, longest-running first within
    // each). Ads with nothing to read (e.g. Google video ads the library returns bare) only fill slots left over.
    const sample = analyzableSample(ranked, maxAds, worthAnalyzing);

    // New breakdowns are paid AI work: they count toward the daily live-run limit (claimed once per request).
    let aiAllowed = true;
    if (sample.some((ad) => worthAnalyzing(ad) && needsBreakdown(ad))) {
      aiAllowed = (await ensureQuota(ctx.nested ? 'compare' : 'teardown')).allowed;
      if (!aiAllowed) pushOnce(notices, QUOTA_PAUSED_NOTICE);
    }

    // Plan: the playbook first, then one breakdown per sampled ad that still needs one, while the budget lasts.
    // Ads readable now claim slots first; an ad that depends on enrichment also leaves room for that lookup.
    let synthReserved = aiAllowed ? budget.take(COST.ai) : 0;
    let room = aiAllowed ? budget.remaining : 0;
    const toAnalyze: AdWithAnalysis[] = [];
    let sampleCut = false;
    for (const ad of [...sample.filter(hasReadableContent), ...sample.filter((a) => !hasReadableContent(a))]) {
      if (!aiAllowed || !needsBreakdown(ad) || !worthAnalyzing(ad)) continue;
      const cost = COST.ai + (hasReadableContent(ad) ? 0 : COST.detail);
      if (room >= cost) {
        room -= cost;
        toAnalyze.push(ad);
      } else {
        sampleCut = true;
      }
    }
    if (sampleCut) budget.trim('ads');
    budget.take(toAnalyze.length * COST.ai);
    const analyzeSet = new Set(toAnalyze);
    // What the run returns: every fetched ad when asked (the dashboard grid), otherwise the analyzed sample.
    // Inside a compare, always the sample — each competitor's teardown is nested in one result.
    const topAds: AdWithAnalysis[] = input.include_all_ads && !ctx.nested ? ranked.slice(0, GRID_MAX_ADS) : sample.slice().sort(byLongevity);
    let analysisCached = 0;
    for (const ad of topAds) {
      if (fresh && !analyzeSet.has(ad)) {
        // A fresh run never shows a saved breakdown it didn't redo.
        ad.analysis = null;
        ad.analysis_latency_ms = null;
      }
      if (analyzeSet.has(ad)) ad.analysis_state = 'queued';
      else if (ad.analysis) {
        ad.analysis_state = 'ready';
        ad.analysis_cached = true;
        analysisCached++;
      } else ad.analysis_state = 'skipped';
    }

    await emit({ type: 'ads', ads: boundGrid(topAds.map(stripAnalysis)) });

    /*
     * Enrichment (best-effort, 1 data-provider credit per lookup) — only for ads that still need a breakdown:
     *   transcripts (videos fetchTranscript can read) · TikTok ad details (copy + landing page) · Google ad details
     *   (copy + destination) · landing-page text (grounds the "landing-page promise" field).
     * It gets whatever budget is left after the fetch, the breakdowns and the playbook.
     */
    const wantTranscripts = toAnalyze.filter((a) => !a.transcript && transcriptEligible(a));
    const wantTiktok = toAnalyze.filter((a) => a.platform === 'tiktok' && !a.copy);
    const wantGoogle = toAnalyze.filter((a) => a.platform === 'google' && !a.copy && !!a.ad_library_url);
    const landingKeysNow = new Set<string>();
    for (const ad of toAnalyze) {
      const key = landingKey(ad.landing_url);
      if (ad.landing_url && key && !isInternalAdLink(ad.landing_url)) landingKeysNow.add(key);
    }
    const landingWant = landingKeysNow.size + wantTiktok.filter((a) => !a.landing_url).length + wantGoogle.filter((a) => !a.landing_url).length;
    const grant = (want: number, cap: number, unit: number) => {
      const n = Math.max(0, Math.min(want, cap, Math.floor(budget.remaining / unit)));
      budget.take(n * unit);
      return n;
    };
    // Lookups a breakdown depends on (the ad has nothing to read without them) are granted first, across all kinds;
    // extras for ads that are readable anyway get what's left.
    const needTranscript: AdWithAnalysis[] = [];
    const needTiktok: AdWithAnalysis[] = [];
    const needGoogle: AdWithAnalysis[] = [];
    // One lookup per ad: an ad that qualifies for two kinds (e.g. a Google video with a YouTube link) takes only
    // the first granted, so it never consumes a lookup reserved for another ad.
    const grantedLookup = new Set<AdWithAnalysis>();
    for (const dependent of [true, false]) {
      const pick = (want: AdWithAnalysis[], need: AdWithAnalysis[], cap: number) => {
        const list = want.filter((a) => !grantedLookup.has(a) && !hasReadableContent(a) === dependent);
        const take = list.slice(0, grant(list.length, cap - need.length, COST.detail));
        for (const a of take) grantedLookup.add(a);
        need.push(...take);
      };
      pick(wantTranscripts, needTranscript, ENRICH_CAPS.transcripts);
      pick(wantTiktok, needTiktok, ENRICH_CAPS.tiktokDetails);
      pick(wantGoogle, needGoogle, ENRICH_CAPS.googleDetails);
    }
    const landingSlots = grant(landingWant, ENRICH_CAPS.landing, COST.page);
    const wantedEnrichment = wantTranscripts.length + wantTiktok.length + wantGoogle.length + landingWant;
    if (wantedEnrichment > 0 && needTranscript.length + needTiktok.length + needGoogle.length + landingSlots === 0) budget.trim('enrichment');

    const enriched = new Set<AdWithAnalysis>();
    if (needTranscript.length + needTiktok.length + needGoogle.length > 0) {
      const parts: string[] = [];
      if (needTranscript.length) parts.push(`${needTranscript.length} video transcript${needTranscript.length === 1 ? '' : 's'}`);
      if (needTiktok.length + needGoogle.length) parts.push(`${needTiktok.length + needGoogle.length} ad detail page${needTiktok.length + needGoogle.length === 1 ? '' : 's'}`);
      await emit({ type: 'stage', stage: 'transcripts', message: `Reading ${parts.join(' and ')}…` });
      await Promise.allSettled([
        ...needTranscript.map(async (ad) => {
          const transcript = await fetchTranscript(cfg, apiKey, ad);
          if (transcript) {
            ad.transcript = transcript;
            await safeDb(() => saveAdTranscript(db, brand.id, ad.id, transcript), undefined, notices);
          }
        }),
        ...needTiktok.map(async (ad) => {
          const d = await fetchTiktokAdDetail(cfg, apiKey, ad.external_id);
          if (!d) return;
          if (d.copy) ad.copy = d.copy;
          if (d.brand && !ad.advertiser) ad.advertiser = d.brand;
          if (d.landing_url) ad.landing_url = d.landing_url;
          if (d.media_url) ad.media_url = d.media_url;
          if (d.thumbnail_url) ad.thumbnail_url = d.thumbnail_url;
          if (d.duration != null) ad.format_detail = `Video · ${Math.floor(d.duration / 60)}:${String(Math.round(d.duration % 60)).padStart(2, '0')}`;
          enriched.add(ad);
        }),
        ...needGoogle.map(async (ad) => {
          if (!ad.ad_library_url) return;
          const d = await fetchGoogleAdDetail(cfg, apiKey, ad.ad_library_url);
          if (!d) return;
          // Never overwrite the list's firstShown/start date with a null detail date — we only fill copy + destination.
          if (d.copy) ad.copy = d.copy;
          if (d.headline) ad.headline = d.headline;
          if (d.landing_url) ad.landing_url = d.landing_url.startsWith('http') ? d.landing_url : `https://${d.landing_url}`;
          if (d.image_url && !ad.media_url) ad.media_url = d.image_url;
          if (d.image_url && !ad.thumbnail_url) ad.thumbnail_url = d.image_url;
          enriched.add(ad);
        }),
      ]);
    }

    // Landing-page text (after detail enrichment, which may have revealed a landing URL), shared by every ad on that page.
    const landingTextByKey = new Map<string, string>();
    if (landingSlots > 0) {
      const targets: { key: string; url: string }[] = [];
      const seenKeys = new Set<string>();
      for (const ad of toAnalyze) {
        const url = ad.landing_url;
        const key = landingKey(url);
        if (!url || !key || isInternalAdLink(url) || seenKeys.has(key)) continue;
        seenKeys.add(key);
        targets.push({ key, url });
        if (targets.length >= landingSlots) break;
      }
      budget.release((landingSlots - targets.length) * COST.page);
      if (targets.length > 0) {
        await emit({ type: 'stage', stage: 'transcripts', message: `Reading ${targets.length} landing page${targets.length === 1 ? '' : 's'}…` });
        await Promise.allSettled(
          targets.map(async ({ key, url }) => {
            const text = await fetchPageText(url, 6000);
            if (text) landingTextByKey.set(key, text);
          }),
        );
      }
    }

    // Persist enriched fields (copy, landing URL, media) before analysis, without touching status or last seen.
    if (enriched.size > 0) await safeDb(() => saveAdDetails(db, brand.id, [...enriched]), undefined, notices);

    // Enrichment that came back empty (or wasn't granted) leaves some ads with nothing to read: skip their breakdown
    // rather than pay for "No clear hook", and hand the slot to the next readable ad still waiting for one (same
    // platform first). Slots nobody can use go back to the budget.
    const unreadable = toAnalyze.filter((a) => !hasReadableContent(a));
    if (unreadable.length > 0) {
      for (const ad of unreadable) ad.analysis_state = 'skipped';
      toAnalyze.splice(0, toAnalyze.length, ...toAnalyze.filter(hasReadableContent));
      const waiting = balancedSample(
        topAds.filter((a) => a.analysis_state === 'skipped' && !a.analysis && hasReadableContent(a)),
        topAds.length,
      );
      const backfilledAds: AdWithAnalysis[] = [];
      for (const dropped of unreadable) {
        const next = waiting.splice(Math.max(0, waiting.findIndex((a) => a.platform === dropped.platform)), 1)[0];
        if (!next) break;
        next.analysis_state = 'queued';
        toAnalyze.push(next);
        backfilledAds.push(next);
      }
      budget.release((unreadable.length - backfilledAds.length) * COST.ai);
      // Tell the dashboard now: these ads were sent as "queued" and will never get an analysis event; the
      // replacements were sent as "skipped" and now are queued.
      await emit({ type: 'analysis_skipped', ad_ids: unreadable.map((a) => a.id), backfilled_ad_ids: backfilledAds.map((a) => a.id) });
    }

    // Parallel AI analysis; each breakdown is saved on the ad's D1 row and reused on later runs.
    const analyzeStart = Date.now();
    const workers = Math.min(concurrency, Math.max(1, toAnalyze.length));
    await emit({
      type: 'stage',
      stage: 'analyzing',
      message: `Analyzing ${toAnalyze.length} of ${topAds.length} ads in parallel (${workers} workers)…`,
    });
    let analysisFailures = 0;
    await mapPool(toAnalyze, concurrency, async (ad) => {
      try {
        const key = landingKey(ad.landing_url);
        const { analysis, latency_ms } = await analyzeAd(cfg, aiKey, ad, (key && landingTextByKey.get(key)) || null);
        ad.analysis = analysis;
        ad.analysis_latency_ms = latency_ms;
        ad.analysis_cached = false;
        ad.analysis_state = 'ready';
        await safeDb(() => saveAdAnalysis(db, brand.id, ad.id, analysis, latency_ms), undefined, notices);
        await emit({ type: 'analysis', ad_id: ad.id, analysis, latency_ms, cached: false });
      } catch (err) {
        analysisFailures++;
        ad.analysis_state = 'failed';
        await emit({ type: 'notice', message: `AI analysis failed for one ad (${err instanceof Error ? err.message.slice(0, 100) : 'error'}) — the ad is shown without a breakdown.` });
      }
    });
    const analyze_ms = Date.now() - analyzeStart;

    // Playbook synthesis (cached per brand + model + prompt + ad set). Never run on an empty sample.
    await emit({ type: 'stage', stage: 'synthesizing', message: 'Synthesizing the competitor playbook…' });
    const synthStart = Date.now();
    const analyzedAds = topAds.filter((a) => a.analysis);
    let synthesis: PlaybookSynthesis | null = null;
    const synthAds = analyzedAds.slice(0, 40);
    let synthesisLatency: number | null = null;
    const fallbackSynthesis = (): PlaybookSynthesis => ({ headline: `The bets behind ${analyzedAds.length} analyzed ads`, summary: '', top_hooks: [], offers: [], plays: [] });

    if (analyzedAds.length === 0) {
      budget.release(synthReserved);
      synthReserved = 0;
      synthesis = { headline: allAds.length ? 'Ad breakdowns unavailable for this run' : 'No active ads found', summary: '', top_hooks: [], offers: [], plays: [] };
      notices.push(
        allAds.length
          ? 'None of these ads could be broken down this time, so the playbook was skipped.'
          : 'No ads were found, so there is no playbook to write yet.',
      );
    } else {
      // Stable inputs only: days_running ticks daily and max_ads differs between Audit and Compare, and either would
      // rewrite the same playbook. Same ads + same breakdowns = same playbook, 0 AI calls.
      const adSetHash = await sha256Hex(synthAds.map((a) => `${a.id}:${a.started_at ?? 'x'}:${JSON.stringify(a.analysis ?? null)}`).join('|'));
      const cacheKey = `teardown2:${brand.id}:${cfg.model}:${PROMPT_VERSION}:${platforms.join(',')}:${adSetHash}`;
      if (!fresh) {
        const cached = await safeDb(() => getAnalysisCache<PlaybookSynthesis>(db, cacheKey), null, notices);
        if (cached) {
          synthesis = cached.result;
          synthesisLatency = cached.latency_ms;
          budget.release(synthReserved);
          synthReserved = 0;
        }
      }
      if (!synthesis) {
        if (!(await ensureQuota(ctx.nested ? 'compare' : 'teardown')).allowed) {
          pushOnce(notices, QUOTA_PAUSED_NOTICE);
          synthesis = fallbackSynthesis();
        } else if (synthReserved === 0 && budget.take(COST.ai) === 0) {
          budget.trim('synthesis');
          synthesis = fallbackSynthesis();
        } else {
          synthReserved = 0;
          try {
            const res = await synthesizePlaybook(cfg, aiKey, brand.display_name, synthAds);
            synthesis = res.synthesis;
            synthesisLatency = res.latency_ms;
            await safeDb(() => putAnalysisCache(db, cacheKey, res.latency_ms, res.synthesis, null, nowIso()), undefined, notices);
          } catch (err) {
            notices.push(`Playbook synthesis failed (${err instanceof Error ? err.message.slice(0, 120) : 'error'}) — showing deterministic stats only.`);
            synthesis = fallbackSynthesis();
          }
        }
      }
    }
    const synthesis_ms = synthesisLatency ?? Date.now() - synthStart;
    const playbook = computePlaybook(analyzedAds, synthesis, allAds, brand.display_name);
    await emit({ type: 'playbook', playbook, latency_ms: synthesis_ms });

    if (analysisFailures > 0) notices.push(`${analysisFailures} ad${analysisFailures === 1 ? '' : 's'} could not be analyzed — they are listed without a breakdown.`);
    if (!ctx.nested) {
      const bn = budgetNotice(budget.trims);
      if (bn) {
        notices.push(bn);
        await emit({ type: 'notice', message: bn });
      }
    }

    const result: TeardownResult = {
      mode: 'live',
      brand,
      fetched_at: cacheHit && plan.oldestCachedAt != null ? new Date(plan.oldestCachedAt).toISOString() : nowStr,
      cache: { hit: cacheHit, age_seconds: ageSeconds, ttl_hours: cfg.cacheTtlHours },
      platforms: platformStatuses,
      ads: boundGrid(topAds),
      total_ads: allAds.length,
      playbook,
      timings: {
        fetch_ms,
        analyze_ms,
        total_ms: Date.now() - t0,
        analysis_calls: analyzedAds.length,
        analysis_cached: analysisCached,
        parallel_workers: workers,
        model: cfg.model,
        synthesis_ms,
      },
      markdown: '',
      notices,
    };
    result.markdown = buildTeardownMarkdown(result);
    await emit({ type: 'stage', stage: 'done', message: 'Teardown complete.' });
    await emit({ type: 'done', result });
    return result;
  }

  /* ================================================================ */
  /* compare_competitors                                               */
  /* ================================================================ */

  async function compareCompetitors(input: CompareInput, opts?: EngineOptions): Promise<CompareResult> {
    return compareCompetitorsStream(input, () => {}, opts);
  }

  async function compareCompetitorsStream(input: CompareInput, emit: EngineEmit, opts?: EngineOptions): Promise<CompareResult> {
    if (isDemo(cfg, opts?.demo)) return demoCompareStream(input, emit);
    return liveCompareStream(input, emit);
  }

  async function demoCompareStream(input: CompareInput, emit: EngineEmit, extraNotices: string[] = []): Promise<CompareResult> {
    const t0 = Date.now();
    const notices = [DEMO_NOTICE, ...extraNotices];
    const discover: DiscoverResult = demoDiscover(input.my_domain);
    await emit({ type: 'discover', result: discover });

    const { defs, notices: setNotices } = demoCompareSet(input.competitors);
    notices.push(...setNotices);
    const platforms = resolvePlatforms(input.platforms);
    const maxAds = input.max_ads ?? 16;

    const competitors = await Promise.all(
      defs.map(async (def): Promise<CompareBrand> => {
        await emit({ type: 'competitor_start', domain: def.domain, name: def.name });
        const teardown = await demoTeardownStream({ brand_or_domain: def.domain, platforms, max_ads: maxAds }, () => {});
        await emit({ type: 'competitor_done', domain: def.domain, teardown });
        return { brand: demoBrandInfo(def), teardown };
      }),
    );

    await emit({ type: 'stage', stage: 'synthesizing', message: 'Writing the opportunity report…' });
    await sleep(280 * cfg.demoLatency);
    const gaps = DEMO_GAPS;
    await emit({ type: 'gaps', gaps });

    const total_ads = competitors.reduce((sum, c) => sum + c.teardown.total_ads, 0);
    const timings: Timings = {
      fetch_ms: Math.max(0, ...competitors.map((c) => c.teardown.timings.fetch_ms)),
      analyze_ms: Math.max(0, ...competitors.map((c) => c.teardown.timings.analyze_ms)),
      total_ms: Date.now() - t0,
      analysis_calls: competitors.reduce((s, c) => s + c.teardown.timings.analysis_calls, 0),
      analysis_cached: 0,
      parallel_workers: competitors.reduce((s, c) => s + c.teardown.timings.parallel_workers, 0),
      model: 'demo-fixture',
      synthesis_ms: 280,
    };
    if (competitors.length !== 4) notices.push('Demo opportunity ideas are fixed examples and cite the four sample competitors.');
    const result: CompareResult = {
      mode: 'demo',
      my_domain: input.my_domain,
      brand_summary: DEMO_MY_BRAND_SUMMARY,
      competitors,
      total_ads,
      gaps,
      gaps_version: GAPS_PROMPT_VERSION,
      timings,
      markdown: '',
      notices,
    };
    result.markdown = buildCompareMarkdown(result);
    await emit({ type: 'stage', stage: 'done', message: 'Comparison complete.' });
    await emit({ type: 'done', result });
    return result;
  }

  async function liveCompareStream(input: CompareInput, emit: EngineEmit): Promise<CompareResult> {
    const t0 = Date.now();
    const notices: string[] = [];
    const platforms = resolvePlatforms(input.platforms);
    const country = normalizeCountry(input.country);
    const maxAds = input.max_ads ?? 16;
    const fresh = Boolean(input.fresh);
    const given = dedupeCompetitors(input.competitors ?? [], input.competitor_profiles);
    const needCompetitors = given.length === 0;
    if (!needCompetitors) {
      // Competitors usually arrive as bare domains picked from an earlier discovery: reuse the names it found
      // ("Ridgeline Supply", not "Ridgelinesupply") so the ad-library searches use the real brand name — and the
      // Meta page id, so the Meta fetch uses that exact page instead of a name lookup.
      const profiles = await loadCompetitorProfiles(input);
      for (const c of given) {
        const p = profiles.get(c.domain);
        if (p) {
          c.name = p.name;
          if (p.meta_page_id) c.meta_page_id = p.meta_page_id;
        }
        // Exact picks passed with the compare are remembered; otherwise the brand's saved picks apply.
        if (c.profiles !== undefined) {
          const b = competitorBrand(c);
          await safeDb(async () => {
            await upsertBrand(db, b);
            await putBrandProfiles(db, b.id, c.profiles ?? null);
          }, undefined);
        } else {
          const saved = await safeDb(() => getBrandProfiles(db, slugifyBrand(c.domain)), null);
          if (saved) c.profiles = saved;
        }
      }
    }
    const planFor = (list: CompetitorSuggestion[]) =>
      Promise.all(
        list.map(async (c) => {
          const p = await planScopes(competitorBrand(c), platforms, country, TEARDOWN_FETCH_LIMIT, fresh, notices);
          p.reanalyze = input.reanalyze === true;
          return p;
        }),
      );

    const discoveryPlatforms = resolveDiscoveryPlatforms(input.platforms);
    const discoveryKey = discoveryCacheKey(cfg, input.my_domain, country, discoveryPlatforms);

    // 1. What's already saved (D1 only) decides whether this run needs paid calls — and the daily quota — at all.
    let context: BrandContext | null = null;
    if (needCompetitors) {
      const cached = fresh ? null : await safeDb(() => readDiscoveryCache(db, discoveryKey, cfg.cacheTtlHours), null, notices);
      if (cached) {
        // Auto-compare takes the same direct-only selection as a fresh discovery — before fetch plans and budget shares.
        context = { brand_summary: cached.brand_summary, competitors: pickAutoCompetitors(cached.competitors), notices: cached.notices ?? [], phrases: cached.phrases, country: cached.country, platforms: cached.platforms };
      }
    } else {
      context = await readCachedSummary(input.my_domain, fresh, notices);
    }
    let suggestions: CompetitorSuggestion[] | null = needCompetitors ? (context?.competitors ?? null) : given;
    let plans = suggestions ? await planFor(suggestions) : null;
    if (!context || !plans || plans.some((p) => p.needsFetch.length > 0)) {
      const quota = await ensureQuota('compare');
      if (!quota.allowed) throw quota.error;
    }

    const budget = rootBudget.carve(rootBudget.remaining);
    try {
      // 2. Brand summary + competitor set (category discovery when the caller gave no competitors).
      const dStart = Date.now();
      if (!context) {
        if (needCompetitors) {
          const out = await runDiscovery(input.my_domain, {
            cfg,
            db,
            aiKey: cfg.aiKey!,
            scKey: env.SCRAPECREATORS_API_KEY!,
            budget,
            fresh,
            country,
            platforms: discoveryPlatforms,
            verify: (targets, verifyPlatforms) => verifyAdvertisers(targets, verifyPlatforms, country, budget),
          });
          context = { brand_summary: out.brand_summary, competitors: out.competitors, notices: out.notices, phrases: out.phrases, country, platforms: discoveryPlatforms };
          const cachedResult: DiscoverResult = {
            mode: 'live',
            my_domain: input.my_domain,
            brand_summary: out.brand_summary,
            competitors: out.competitors,
            timings: { total_ms: Date.now() - dStart, model: cfg.model },
            notices: out.notices,
            phrases: out.phrases,
            country,
            platforms: discoveryPlatforms,
            checked_at: nowIso(),
          };
          if (!out.degraded) await safeDb(() => writeDiscoveryCache(db, discoveryKey, cachedResult), undefined);
        } else {
          context = await computeSummary(input.my_domain, budget, fresh);
        }
      }
      if (needCompetitors) {
        suggestions = pickAutoCompetitors(context.competitors);
        // Discovered competitors reuse the exact profiles saved for them earlier, when there are any.
        for (const c of suggestions) {
          if (c.profiles === undefined) {
            const saved = await safeDb(() => getBrandProfiles(db, slugifyBrand(c.domain)), null);
            if (saved) c.profiles = saved;
          }
        }
      }
      notices.push(...context.notices);
      const discoverMs = Date.now() - dStart;

      const discoverResult: DiscoverResult = {
        mode: 'live',
        my_domain: input.my_domain,
        brand_summary: context.brand_summary,
        competitors: suggestions ?? [],
        timings: { total_ms: discoverMs, model: cfg.model },
        notices: [],
        phrases: context.phrases,
        country: context.country ?? country,
        platforms: context.platforms ?? discoveryPlatforms,
        checked_at: nowIso(),
      };
      await emit({ type: 'discover', result: discoverResult });

      if (!suggestions || suggestions.length === 0) throw new Error('No competitors to compare. Pass competitors explicitly or try a more specific domain.');
      if (!plans) plans = await planFor(suggestions);
      const competitorPlans = plans;
      const competitorList = suggestions;

      // 3. One shared budget: keep a call for the gap report, then split the rest across competitors
      //    (saved competitors need little, so the ones that must be fetched get the remainder).
      let gapsReserve = budget.take(COST.ai);
      const shares = waterFill(
        budget.remaining,
        competitorPlans.map((p) => competitorNeed(p, maxAds)),
      );
      const perBrandConcurrency = Math.max(2, Math.floor(cfg.concurrency / Math.max(1, competitorList.length)) + 1);
      const settled = await Promise.allSettled(
        competitorList.map(async (c, i): Promise<CompareBrand> => {
          const slice = budget.carve(shares[i] ?? 0);
          const plan = competitorPlans[i]!;
          try {
            await emit({ type: 'competitor_start', domain: c.domain, name: c.name });
            const teardown = await liveTeardownStream({ brand_or_domain: c.domain, platforms, max_ads: maxAds, fresh, country }, () => {}, {
              plan,
              budget: slice,
              nested: true,
              concurrency: perBrandConcurrency,
            });
            await emit({ type: 'competitor_done', domain: c.domain, teardown });
            return { brand: plan.brand, teardown };
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Teardown failed';
            await emit({ type: 'competitor_error', domain: c.domain, message });
            throw err;
          } finally {
            slice.close();
          }
        }),
      );
      const competitors: CompareBrand[] = [];
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') competitors.push(r.value);
        else notices.push(`${competitorList[i]!.name} could not be torn down: ${r.reason instanceof Error ? r.reason.message.slice(0, 120) : 'error'}`);
      });
      if (competitors.length === 0) throw new Error('Every competitor teardown failed — check your API keys and try again.');

      // 4. Gap report (cached per brand + model + prompt + evidence). Never written from an empty sample.
      await emit({ type: 'stage', stage: 'synthesizing', message: 'Writing the opportunity report…' });
      const synthStart = Date.now();
      const briefs = competitors.map((c) => ({
        name: c.brand.display_name,
        ads: c.teardown.ads,
        platformCounts: platformMixRecord(c.teardown.ads),
      }));
      let gaps: Gap[] | null = null;
      let gapsMs = 0;
      if (briefs.every((b) => b.ads.length === 0)) {
        budget.release(gapsReserve);
        gapsReserve = 0;
        gaps = [];
        notices.push('None of the competitors returned ads, so there are no opportunities to report yet.');
      } else {
        // Hash the exact prompt the model will read, so any change to ads, angles, offers or positioning invalidates it.
        const gapsHash = await sha256Hex(buildGapsPrompt(input.my_domain, context.brand_summary, briefs));
        const cacheKey = `gaps:${slugifyBrand(input.my_domain)}:${cfg.model}:${PROMPT_VERSION}:${GAPS_PROMPT_VERSION}:${gapsHash}`;
        if (!fresh) {
          const cached = await safeDb(() => getAnalysisCache<{ gaps: Gap[] }>(db, cacheKey), null, notices);
          if (cached?.result?.gaps) {
            gaps = cached.result.gaps;
            budget.release(gapsReserve);
            gapsReserve = 0;
          }
        }
        if (!gaps) {
          if (!(await ensureQuota('compare')).allowed) {
            pushOnce(notices, QUOTA_PAUSED_NOTICE);
            gaps = [];
          } else if (gapsReserve === 0 && budget.take(COST.ai) === 0) {
            budget.trim('synthesis');
            gaps = [];
          } else {
            gapsReserve = 0;
            try {
              const res = await synthesizeGaps(cfg, cfg.aiKey!, input.my_domain, context.brand_summary, briefs);
              gaps = res.gaps.slice(0, 5);
              gapsMs = res.latency_ms;
              await safeDb(() => putAnalysisCache(db, cacheKey, res.latency_ms, { gaps }, null, nowIso()), undefined, notices);
            } catch (err) {
              gaps = [];
              notices.push(`Opportunity synthesis failed (${err instanceof Error ? err.message.slice(0, 120) : 'error'}) — the comparison matrix is still complete.`);
            }
          }
        }
      }
      gapsMs = gapsMs || Date.now() - synthStart;
      await emit({ type: 'gaps', gaps });

      const bn = budgetNotice(budget.trims);
      if (bn) {
        notices.push(bn);
        await emit({ type: 'notice', message: bn });
      }

      const total_ads = competitors.reduce((sum, c) => sum + c.teardown.total_ads, 0);
      const timings: Timings = {
        fetch_ms: Math.max(0, ...competitors.map((c) => c.teardown.timings.fetch_ms)),
        analyze_ms: Math.max(0, ...competitors.map((c) => c.teardown.timings.analyze_ms)),
        total_ms: Date.now() - t0,
        analysis_calls: competitors.reduce((s, c) => s + c.teardown.timings.analysis_calls, 0),
        analysis_cached: competitors.reduce((s, c) => s + c.teardown.timings.analysis_cached, 0),
        parallel_workers: Math.max(0, ...competitors.map((c) => c.teardown.timings.parallel_workers)),
        model: cfg.model,
        synthesis_ms: gapsMs,
      };
      const result: CompareResult = {
        mode: 'live',
        my_domain: input.my_domain,
        brand_summary: context.brand_summary,
        competitors,
        total_ads,
        gaps,
        gaps_version: GAPS_PROMPT_VERSION,
        timings,
        markdown: '',
        notices,
      };
      result.markdown = buildCompareMarkdown(result);
      await emit({ type: 'stage', stage: 'done', message: 'Comparison complete.' });
      await emit({ type: 'done', result });
      return result;
    } finally {
      budget.close();
    }
  }

  /* ================================================================ */
  /* diff_brand_ads                                                    */
  /* ================================================================ */

  async function diffBrandAds(input: DiffInput, opts?: EngineOptions): Promise<DiffResult> {
    const now = Date.now();
    const nowStr = new Date(now).toISOString();

    if (isDemo(cfg, opts?.demo)) {
      const { def, matched } = resolveDemoBrand(input.brand_or_domain);
      const brand = demoBrandInfo(def);
      const ads = buildDemoAds(def, now);
      const byStart = ads.slice().sort((a, b) => Date.parse(b.started_at ?? '') - Date.parse(a.started_at ?? ''));
      const newAds = byStart.slice(0, 2).map(stripAnalysis);
      const stopped = [demoStoppedAd(def, now)].map(stripAnalysis);
      const notices = [DEMO_NOTICE];
      if (!matched) notices.push(demoStandInNotice(input.brand_or_domain, def.name));
      const result: DiffResult = {
        mode: 'demo',
        brand,
        fetched_at: nowStr,
        previous_at: new Date(now - 2 * DAY_MS).toISOString(),
        has_previous: true,
        new_ads: newAds,
        stopped_ads: stopped,
        still_active: Math.max(0, ads.length - newAds.length),
        markdown: '',
        notices,
      };
      result.markdown = buildDiffMarkdown(result);
      return result;
    }

    const brand = resolveBrandInput(input.brand_or_domain);
    const notices: string[] = [];
    const country = input.country ? normalizeCountry(input.country) : undefined;
    if (input.fresh) {
      const refreshed = await fetchBrandAds({ brand_or_domain: input.brand_or_domain, fresh: true, country });
      if (refreshed.mode === 'demo') notices.push('Daily live-run limit reached — compared the last two saved snapshots instead of taking a new one.');
    }
    // Compare like with like: the newest snapshot, and the one before it for the same country.
    const [latest] = await safeDb(() => getSnapshots(db, brand.id, 1, country), [], notices);
    const adsNow = await safeDb(() => getBrandAds(db, brand.id, nowStr), [], notices);

    if (!latest) {
      notices.push('No snapshots yet for this brand — run fetch_brand_ads or teardown_brand first.');
      const result: DiffResult = {
        mode: 'live',
        brand,
        fetched_at: nowStr,
        previous_at: null,
        has_previous: false,
        new_ads: [],
        stopped_ads: [],
        still_active: 0,
        markdown: '',
        notices,
      };
      result.markdown = buildDiffMarkdown(result);
      return result;
    }

    const [, previous] = await safeDb(() => getSnapshots(db, brand.id, 2, latest.country), [], notices);
    const latestIds: string[] = parseIdList(latest.ad_ids_json);
    const adsById = new Map(adsNow.map((a) => [a.id, a]));

    if (!previous) {
      const result: DiffResult = {
        mode: 'live',
        brand,
        fetched_at: latest.fetched_at,
        previous_at: null,
        has_previous: false,
        new_ads: [],
        stopped_ads: [],
        still_active: latestIds.length,
        markdown: '',
        notices,
      };
      result.markdown = buildDiffMarkdown(result);
      return result;
    }

    const prevIds = parseIdList(previous.ad_ids_json);
    const prevSet = new Set(prevIds);
    const latestSet = new Set(latestIds);
    const new_ads = latestIds.filter((id) => !prevSet.has(id)).map((id) => adsById.get(id)).filter(Boolean).map((a) => stripAnalysis(a!));
    const stopped_ads = prevIds.filter((id) => !latestSet.has(id)).map((id) => adsById.get(id)).filter(Boolean).map((a) => stripAnalysis(a!));
    const still_active = latestIds.filter((id) => prevSet.has(id)).length;

    const result: DiffResult = {
      mode: 'live',
      brand,
      fetched_at: latest.fetched_at,
      previous_at: previous.fetched_at,
      has_previous: true,
      new_ads: new_ads.sort(byLongevity),
      stopped_ads: stopped_ads.sort(byLongevity),
      still_active,
      markdown: '',
      notices,
    };
    result.markdown = buildDiffMarkdown(result);
    return result;
  }

  /* ================================================================ */
  /* search_profiles — the profile picker                              */
  /* ================================================================ */

  /**
   * Exact profiles per platform for a brand name: Meta pages, Google advertisers, LinkedIn company pages, TikTok
   * advertisers. One ad-library call per platform (cached 24h per platform + query + country); the user picks
   * the right one and the teardown fetches by its id.
   */
  async function searchProfiles(input: ProfileSearchInput, opts?: EngineOptions): Promise<ProfileSearchResult> {
    // Page and advertiser search matches names, not URLs: "fireworks.ai" searches as "Fireworks".
    const typed = input.query.trim().replace(/\s+/g, ' ');
    const query = normalizeDomain(typed) ? displayNameFromInput(typed) : typed;
    const country = normalizeCountry(input.country);
    const platforms = resolvePlatforms(input.platforms);
    if (isDemo(cfg, opts?.demo)) return { ...demoProfileSearch(query, country, platforms), query: typed };

    const apiKey = env.SCRAPECREATORS_API_KEY!;
    const results: ProfileSearchResult['results'] = {};
    const errors: ProfileSearchResult['errors'] = {};
    let domains: string[] = [];
    const budget = rootBudget.carve(rootBudget.remaining);
    // Paid lookups count toward the daily limits (claimed once, only if something isn't cached).
    const quota: { denied: QuotaError | null } = { denied: null };
    const quotaOk = async (): Promise<boolean> => {
      const q = await ensureQuota('search');
      if (!q.allowed) quota.denied = q.error;
      return q.allowed;
    };
    try {
      await Promise.all(
        platforms.map(async (platform) => {
          const key = `profsearch1:${platform}:${query.toLowerCase()}:${country}`;
          if (!input.fresh) {
            const cached = await safeDb(() => getAnalysisCache<{ matches: ProfileMatch[]; domains?: string[] }>(db, key), null);
            if (cached && Date.now() - Date.parse(cached.created_at) < cfg.cacheTtlHours * 3_600_000) {
              results[platform] = cached.result.matches;
              if (cached.result.domains?.length) domains = cached.result.domains;
              return;
            }
          }
          if (!(await quotaOk())) {
            errors[platform] = "Today's live lookup limit is used up — try again tomorrow";
            return;
          }
          if (budget.take(2) < 2) {
            errors[platform] = 'Skipped to stay within the request limit';
            return;
          }
          const run =
            platform === 'meta'
              ? searchMetaPages(cfg, apiKey, query)
              : platform === 'google'
                ? searchGoogleAdvertisers(cfg, apiKey, query, country)
                : platform === 'linkedin'
                  ? searchLinkedinCompanies(cfg, apiKey, query, country)
                  : searchTiktokAdvertisers(cfg, apiKey, query, country);
          const out = await run.catch(() => ({ ok: false as const, status: 0, message: "Couldn't reach the ad library — try again shortly" }));
          if (!out.ok) {
            errors[platform] = out.message;
            return;
          }
          results[platform] = out.matches;
          if (out.domains?.length) domains = out.domains;
          await safeDb(() => putAnalysisCache(db, key, 0, { matches: out.matches, domains: out.domains ?? [] }, null, nowIso()), undefined);
        }),
      );
    } finally {
      budget.close();
    }
    // Nothing saved to fall back on and over a cap: answer with the limit (429) instead of an empty picker.
    if (quota.denied && Object.keys(results).length === 0) throw quota.denied;
    // Echo what was typed (the picker matches its results to its own input); `query` above is what was searched.
    return { query: typed, country, results, errors, domains, mode: 'live' };
  }

  /* ================================================================ */
  /* brief_saved_ads — a creative brief from the user's saved ads      */
  /* ================================================================ */

  /** One AI call turns saved ads into a brief (hooks, angles, concepts to test). Demo Mode gets a deterministic brief. */
  async function briefSavedAds(input: BriefInput, opts?: EngineOptions): Promise<BriefResult> {
    const ads = input.ads.slice(0, 30);
    if (isDemo(cfg, opts?.demo)) return demoBrief(ads);
    // Paid AI work counts toward the daily limits, like every other live call.
    const quota = await ensureQuota('brief');
    if (!quota.allowed) throw quota.error;
    const res = await writeSavedBrief(cfg, cfg.aiKey!, ads);
    const d = res.data;
    const brief = {
      headline: d.headline.trim() || 'Creative brief from your saved ads',
      summary: d.summary.trim(),
      hooks: d.hooks.filter((h) => h.hook.trim()).slice(0, 5),
      angles: d.angles.map((a) => a.trim()).filter(Boolean).slice(0, 5),
      tests: d.tests.filter((t) => t.hook.trim()).slice(0, 5),
    };
    return { ...brief, markdown: briefMarkdown(brief, ads), mode: 'live' };
  }

  /* ================================================================ */
  /* Tracked refresh (Cron) — ad lists only                            */
  /* ================================================================ */

  /**
   * Re-fetch one tracked brand's ad lists (all countries, the teardown page size) and save them. New ads get their
   * first_seen_at; missing ads are marked stopped only under runScopeFetch's rules (a complete list from the same
   * identity — never a truncated, identity-filtered or single-country one). No AI calls, no enrichment; the fetch is
   * claimed as one 'ads' operation against the engine's caller. Platforms fetched within CACHE_TTL_HOURS are reused,
   * and a platform whose last check found no ads is only re-checked weekly.
   */
  async function refreshTrackedBrand(row: TrackedBrandRow): Promise<TrackedRefreshResult> {
    const name = row.display_name || displayNameFromInput(row.query);
    const base = { brand_id: row.id, name, platforms: [] as PlatformStatus[], new_ads: [] as AdWithAnalysis[], stopped_ads: [] as AdWithAnalysis[] };
    if (isDemo(cfg)) return { ...base, status: 'skipped', message: 'Demo mode: tracked brands are not refreshed.' };

    let profiles: BrandProfiles | null = null;
    try {
      profiles = row.profiles_json ? (JSON.parse(row.profiles_json) as BrandProfiles) : null;
    } catch {
      profiles = null;
    }
    const brand = withProfiles({ id: row.id, query: row.query, domain: row.domain, display_name: name, initials: initials(name) }, profiles);
    const nowMs = Date.now();
    const nowStr = new Date(nowMs).toISOString();
    const notices: string[] = [];

    const scopes = await getFetchScopes(db, brand.id, 'ALL');
    const platforms = PLATFORMS.filter((p) => {
      const s = scopes.find((r) => r.platform === p);
      if (!s || s.status !== 'empty' || rowIdentity(s) !== scopeIdentity(brand, p)) return true;
      const at = Date.parse(s.fetched_at);
      return !Number.isFinite(at) || nowMs - at >= EMPTY_RECHECK_MS;
    });
    if (platforms.length === 0) {
      await touchBrandRefreshed(db, brand.id, nowStr);
      return { ...base, status: 'refreshed', message: 'No platform due for a re-check.' };
    }

    const plan = await planScopes(brand, platforms, 'ALL', TEARDOWN_FETCH_LIMIT, false, notices);
    if (plan.needsFetch.length > 0) {
      // Recorded like any live fetch; the cron runs as SYSTEM_CALLER, so only the global daily cap can stop it.
      const quota = await ensureQuota('ads');
      if (!quota.allowed) return { ...base, status: 'skipped', message: quota.error.message };
    }
    const before = new Map([...plan.stored.values()].map((a) => [a.id, a.status]));
    const budget = rootBudget.carve(rootBudget.remaining);
    let statuses: PlatformStatus[];
    try {
      statuses = (await runScopeFetch(plan, budget, { reserve: 0, nowStr, notices })).statuses;
    } finally {
      budget.close();
    }
    if (notices.includes(SAVED_RESULTS_UNAVAILABLE)) {
      return { ...base, platforms: statuses, status: 'error', message: SAVED_RESULTS_UNAVAILABLE };
    }

    const after = await getBrandAds(db, brand.id, nowStr);
    const launchedAfter = nowMs - NEW_AD_DAYS * DAY_MS;
    // Same rule as "new this week" (newAdSql): the brand's first fetch is the baseline, and old launches aren't new.
    const new_ads = after
      .filter((a) => before.size > 0 && !before.has(a.id) && (!a.started_at || Date.parse(a.started_at) >= launchedAfter))
      .map(stripAnalysis);
    const stopped_ads = after.filter((a) => a.status === 'stopped' && before.get(a.id) === 'active').map(stripAnalysis);
    const failed = statuses.filter((s) => s.status === 'error' || s.status === 'unavailable' || s.status === 'skipped');
    // Nothing answered: leave last_refreshed_at alone so the brand isn't shown as checked (and goes first next run).
    if (failed.length === statuses.length) {
      return { ...base, platforms: statuses, status: 'error', message: `No ad library answered: ${failed.map((s) => s.platform).join(', ')}.` };
    }
    await touchBrandRefreshed(db, brand.id, nowStr);
    return {
      ...base,
      status: 'refreshed',
      platforms: statuses,
      new_ads,
      stopped_ads,
      message: failed.length ? `Not checked this time: ${failed.map((s) => s.platform).join(', ')}.` : undefined,
    };
  }

  return {
    cfg,
    refreshTrackedBrand,
    trackBrand: (input: TrackBrandInput, opts?: EngineOptions) => trackBrandTool(db, cfg, input, opts),
    whatsNew: (input: WhatsNewInput, opts?: EngineOptions) => whatsNew(db, cfg, input, opts),
    briefSavedAds,
    searchProfiles,
    discoverCompetitors,
    discoverCompetitorsStream,
    fetchBrandAds,
    teardownBrand,
    teardownBrandStream,
    compareCompetitors,
    compareCompetitorsStream,
    diffBrandAds,
  };
}

/* ------------------------------------------------------------------ */
/* Saved-ads brief                                                     */
/* ------------------------------------------------------------------ */

type BriefAd = BriefInput['ads'][number];

/** Demo Mode: a brief computed from the saved ads alone — no AI call, no invented metrics. */
function demoBrief(ads: BriefAd[]): BriefResult {
  const brands = [...new Set(ads.map((a) => a.brand).filter(Boolean))];
  const formats = [...new Set(ads.map((a) => a.format).filter(Boolean))];
  const hooks = ads
    .filter((a) => a.hook.trim())
    .sort((a, b) => (b.days_running ?? -1) - (a.days_running ?? -1))
    .filter((a, i, list) => list.findIndex((x) => x.hook.toLowerCase() === a.hook.toLowerCase()) === i)
    .slice(0, 5)
    .map((a) => ({ hook: a.hook.trim(), why: a.angle.trim() || (a.days_running != null ? `Running ${a.days_running} days for ${a.brand || 'a competitor'}.` : `Saved from ${a.brand || 'a competitor'}.`) }));
  const angles = [...new Set(ads.map((a) => a.angle.trim()).filter(Boolean))].slice(0, 5);
  const tests = hooks.slice(0, 3).map((h, i) => ({
    hook: `Remake “${h.hook}” for your own offer`,
    format: ads.find((a) => a.hook.trim() === h.hook)?.format || 'Static offer card',
    why: `Concept ${i + 1} borrows the structure of a saved ad that has held up.`,
  }));
  const brief = {
    headline: `${ads.length} saved ad${ads.length === 1 ? '' : 's'}, ${hooks.length} hook${hooks.length === 1 ? '' : 's'} to steal`,
    summary: `These saved ads come from ${brands.length ? brands.slice(0, 3).join(', ') : 'competitors'}${brands.length > 3 ? ` and ${brands.length - 3} more` : ''}, mostly in ${formats.slice(0, 2).join(' and ') || 'mixed formats'}. Demo Mode computes this brief from the saved ads alone — turn Demo Mode off for an AI-written brief.`,
    hooks,
    angles,
    tests,
  };
  return { ...brief, markdown: briefMarkdown(brief, ads), mode: 'demo' };
}

/** Untrusted text in copied Markdown: one line, Markdown syntax neutralized (no embedded links/images/headings). */
function mdSafe(s: string): string {
  return s.replace(/\r?\n+/g, ' ').replace(/([\\`*_{}\[\]()#+\-.!|>~<])/g, '\\$1').trim();
}

function briefMarkdown(b: Omit<BriefResult, 'markdown' | 'mode'>, ads: BriefAd[]): string {
  const lines: string[] = [`# Creative brief — ${mdSafe(b.headline)}`, ''];
  if (b.summary) lines.push(mdSafe(b.summary), '');
  const brands = [...new Set(ads.map((a) => a.brand).filter(Boolean))].map(mdSafe);
  lines.push(`_From ${ads.length} saved ad${ads.length === 1 ? '' : 's'}${brands.length ? ` · ${brands.join(', ')}` : ''}_`, '');
  if (b.hooks.length) {
    lines.push('## Hooks worth stealing', '');
    for (const h of b.hooks) lines.push(`- **${mdSafe(h.hook)}**${h.why ? ` — ${mdSafe(h.why)}` : ''}`);
    lines.push('');
  }
  if (b.angles.length) {
    lines.push('## Angles in play', '');
    for (const a of b.angles) lines.push(`- ${mdSafe(a)}`);
    lines.push('');
  }
  if (b.tests.length) {
    lines.push('## Concepts to test', '');
    for (const t of b.tests) lines.push(`- **${mdSafe(t.hook)}**${t.format ? ` (${mdSafe(t.format)})` : ''}${t.why ? ` — ${mdSafe(t.why)}` : ''}`);
    lines.push('');
  }
  lines.push('---', '_Generated by XrayAds · days running is the signal._');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const QUOTA_PAUSED_NOTICE = "Today's live limit is reached — showing saved breakdowns only. New ones resume tomorrow (UTC).";
const SAVED_RESULTS_UNAVAILABLE = 'Saved results are unavailable right now — continuing without them.';

function stripAnalysis(ad: Ad & { analysis?: AdAnalysis | null; analysis_latency_ms?: number | null }): AdWithAnalysis {
  return { ...ad, analysis: ad.analysis ?? null, analysis_latency_ms: ad.analysis_latency_ms ?? null };
}

/** A freshly fetched ad, keeping what earlier runs saved for it (breakdown unless fresh, transcript, enriched fields). */
function mergeStored(ad: Ad, stored: StoredAd | undefined, keepAnalysis: boolean): AdWithAnalysis {
  if (!stored) return { ...ad, analysis: null, analysis_latency_ms: null };
  return {
    ...ad,
    copy: ad.copy || stored.copy || '',
    headline: ad.headline ?? stored.headline,
    cta: ad.cta ?? stored.cta,
    landing_url: ad.landing_url ?? stored.landing_url,
    format_detail: ad.format_detail ?? stored.format_detail,
    media_url: ad.media_url ?? stored.media_url,
    // Meta has no detail enrichment: the fresh fetch is authoritative (older rows may hold the page's profile picture).
    thumbnail_url: ad.platform === 'meta' ? ad.thumbnail_url : (ad.thumbnail_url ?? stored.thumbnail_url),
    transcript: ad.transcript ?? stored.transcript,
    ad_library_url: ad.ad_library_url ?? stored.ad_library_url,
    started_at: ad.started_at ?? stored.started_at,
    first_seen_at: stored.first_seen_at ?? null,
    analysis: keepAnalysis ? stored.analysis : null,
    analysis_latency_ms: keepAnalysis ? stored.analysis_latency_ms : null,
  };
}

function toPlatformStatus(r: PlatformFetchResult): PlatformStatus {
  return { platform: r.platform, status: r.status, ads: r.ads.length, latency_ms: r.latency_ms, message: r.message };
}

function demoPlatformStatus(platform: Platform, count: number, latency = 180): PlatformStatus {
  if (platform === 'linkedin' && count === 0) {
    return { platform, status: 'empty', ads: 0, latency_ms: latency, message: 'No LinkedIn ads found — common for consumer brands; LinkedIn skews B2B' };
  }
  return {
    platform,
    status: count > 0 ? 'ok' : 'empty',
    ads: count,
    latency_ms: latency,
    message: count > 0 ? undefined : `No active ${platform} ads in the demo data`,
  };
}

function coverageNotices(statuses: PlatformStatus[]): string[] {
  const notices: string[] = [];
  const failed = statuses.filter((s) => s.status === 'error');
  const unavailable = statuses.filter((s) => s.status === 'unavailable');
  if (failed.length) notices.push(`${failed.map((s) => s.platform).join(', ')} failed to respond (${failed.map((s) => s.message ?? 'error').join('; ')}) — results from the other platforms are shown.`);
  if (unavailable.length) notices.push(`${unavailable.map((s) => s.platform).join(', ')} lookup unavailable: ${unavailable[0]!.message ?? 'not supported upstream'}.`);
  return notices;
}

/** Rough subrequest need of one competitor teardown inside a compare (Infinity = needs a live fetch). */
function competitorNeed(plan: ScopePlan, maxAds: number): number {
  if (plan.fresh || plan.reanalyze || plan.needsFetch.length > 0) return Number.POSITIVE_INFINITY;
  const top = balancedSample(
    plan.cached.flatMap((c) => c.ads),
    maxAds,
  );
  const unanalyzed = top.filter((a) => !a.analysis).length;
  // The playbook, plus per ad that still needs one: the breakdown, a detail lookup and a landing page (2 units).
  return COST.ai + unanalyzed * (COST.ai + COST.detail + COST.page);
}

/**
 * Split `total` across needs, smallest first, never giving anyone more than an equal share of what's left.
 * Whatever is left once every need is covered is spread equally as headroom: needs are estimates, and an unused
 * slice is returned to the parent when its competitor finishes (SubrequestBudget.close).
 */
export function waterFill(total: number, needs: number[]): number[] {
  const shares = needs.map(() => 0);
  const order = needs.map((_, i) => i).sort((a, b) => needs[a]! - needs[b]!);
  let left = Math.max(0, total);
  let count = needs.length;
  for (const i of order) {
    const give = Math.min(needs[i]!, Math.floor(left / count));
    shares[i] = give;
    left -= give;
    count--;
  }
  if (needs.length > 0 && left > 0) {
    const extra = Math.floor(left / needs.length);
    if (extra > 0) for (let i = 0; i < shares.length; i++) shares[i]! += extra;
  }
  return shares;
}

function ageSecondsSince(ms: number | null, now: number): number | null {
  return ms == null ? null : Math.max(0, Math.floor((now - ms) / 1000));
}

function platformOfId(id: string): string {
  const i = id.indexOf(':');
  return i > 0 ? id.slice(0, i) : id;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

function pushOnce(list: string[], message: string): void {
  if (!list.includes(message)) list.push(message);
}

function parseIdList(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function configSummary(cfg: RuntimeConfig) {
  // isDemo() throws on an invalid live config; report the problem instead so the dashboard (and demo) still load.
  let demoDefault = true;
  try {
    demoDefault = isDemo(cfg);
  } catch {
    demoDefault = true;
  }
  return {
    demo_default: demoDefault,
    config_error: cfg.configError ?? null,
    demo_mode_env: cfg.demoEnv,
    has_scrapecreators_key: cfg.hasScrapeCreatorsKey,
    has_ai_key: cfg.hasAiKey,
    ai_provider: cfg.aiProvider,
    ai_provider_label: cfg.aiLabel,
    model: cfg.model,
    concurrency: cfg.concurrency,
    cache_ttl_hours: cfg.cacheTtlHours,
    live_daily_run_limit: cfg.liveDailyRunLimit,
    platforms: [...PLATFORMS],
    demo_brands: listDemoBrands(),
    version: '0.1.0',
  };
}

function demoStandInNotice(query: string, standIn: string): string {
  return `"${query}" isn't in the demo data, so ${standIn} is shown instead. Turn Demo Mode off to fetch it live.`;
}
