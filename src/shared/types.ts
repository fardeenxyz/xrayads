// Shared domain types — used by the Worker engine, MCP server, REST API and SolidJS client.

export const PLATFORMS = ['meta', 'google', 'tiktok', 'linkedin'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABELS: Record<Platform, string> = {
  meta: 'Meta',
  google: 'Google · YouTube',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
};

export const PLATFORM_SHORT_LABELS: Record<Platform, string> = {
  meta: 'Meta',
  google: 'Google',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
};

export type MediaType = 'video' | 'image' | 'carousel' | 'text' | 'unknown';
export type AdStatus = 'active' | 'stopped';
export type PlatformStatusKind = 'ok' | 'empty' | 'error' | 'unavailable' | 'skipped';

export interface Ad {
  /** `${platform}:${externalId}` */
  id: string;
  external_id: string;
  brand_id: string;
  platform: Platform;
  status: AdStatus;
  started_at: string | null;
  ended_at: string | null;
  /** Computed at read time from started_at. Null when the platform hides the start date. */
  days_running: number | null;
  copy: string;
  headline: string | null;
  cta: string | null;
  landing_url: string | null;
  media_type: MediaType;
  media_url: string | null;
  thumbnail_url: string | null;
  transcript: string | null;
  ad_library_url: string | null;
  /** Human format hint, e.g. "Video · 0:22" or "Carousel · 3 cards". */
  format_detail: string | null;
  /** Advertiser / page name as reported by the platform (not persisted; re-derived on fetch). */
  advertiser?: string | null;
  /** The platform's id for that advertiser (Meta page, LinkedIn company, TikTok business) — not persisted. */
  advertiser_id?: string | null;
  first_seen_at?: string | null;
  last_seen_at?: string | null;
}

export interface AdAnalysis {
  hook: string;
  angle: string;
  emotional_trigger: string;
  offer: string;
  cta: string;
  landing_page_promise: string;
  format: string;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Where an ad's AI breakdown stands: `queued` (this run is analyzing it), `ready` (has one), `skipped` (outside
 * the analyzed sample or the run's request limit) or `failed`. Absent on results saved before it existed.
 */
export type AnalysisState = 'queued' | 'ready' | 'skipped' | 'failed';

export interface AdWithAnalysis extends Ad {
  analysis: AdAnalysis | null;
  /** ms the AI call took for this ad; null if not analyzed yet. */
  analysis_latency_ms: number | null;
  analysis_cached?: boolean;
  analysis_state?: AnalysisState;
}

export interface PlatformStatus {
  platform: Platform;
  status: PlatformStatusKind;
  ads: number;
  latency_ms: number;
  message?: string;
}

export interface BrandInfo {
  id: string;
  query: string;
  domain: string | null;
  display_name: string;
  initials: string;
  /** Meta Ad Library page id when known — the teardown fetches that exact page instead of a name lookup. */
  meta_page_id?: string | null;
  /** Exact profiles picked per platform; a platform without one is looked up by domain or name. */
  profiles?: BrandProfiles | null;
}

/** A brand's exact identity on one platform, as picked in the profile search. */
export interface ProfileRef {
  /** Meta page id · Google advertiser id (AR…) · LinkedIn company id · TikTok advertiser business id. */
  id: string;
  name: string;
}

export type BrandProfiles = Partial<Record<Platform, ProfileRef>>;

/** One result of the per-platform profile search (what the picker lists). */
export interface ProfileMatch extends ProfileRef {
  platform: Platform;
  /** Avatar or logo URL, when the platform returns one. */
  image: string | null;
  /** One line of context: likes, followers, region, ads estimate, category. */
  detail: string | null;
  verified: boolean;
  /** The profile on the platform or its ad library. */
  url: string | null;
  /**
   * Best-guess website for a profile the platform returns without an image (Google: the name matches a domain
   * Google lists for the query; TikTok: the advertiser name is itself a domain). Used for a site icon.
   */
  domain?: string | null;
}

export interface ProfileSearchResult {
  query: string;
  country: string;
  /** Up to 6 matches per platform searched, best first. */
  results: Partial<Record<Platform, ProfileMatch[]>>;
  /** Platforms whose search failed, with a plain-language reason. */
  errors: Partial<Record<Platform, string>>;
  /** Domains Google lists for the query (helps pick the right brand). */
  domains: string[];
  mode: 'demo' | 'live';
}

export interface PlaybookHook {
  hook: string;
  days_running: number | null;
  platform: Platform;
  format: string;
  ad_id: string | null;
}

export interface PlaybookOffer {
  offer: string;
  ads: number;
}

export interface PlaybookFormat {
  format: string;
  share: number;
  ads: number;
}

export interface PlaybookPlatformMix {
  platform: Platform;
  ads: number;
  share: number;
}

export interface Playbook {
  headline: string;
  summary: string;
  platform_mix: PlaybookPlatformMix[];
  top_hooks: PlaybookHook[];
  offers: PlaybookOffer[];
  formats: PlaybookFormat[];
  longest_running_days: number | null;
  plays: string[];
}

export interface Timings {
  fetch_ms: number;
  analyze_ms: number;
  total_ms: number;
  analysis_calls: number;
  analysis_cached: number;
  parallel_workers: number;
  model: string;
  synthesis_ms: number | null;
}

export interface CacheInfo {
  hit: boolean;
  age_seconds: number | null;
  ttl_hours: number;
}

export interface TeardownResult {
  mode: 'demo' | 'live';
  brand: BrandInfo;
  fetched_at: string;
  cache: CacheInfo;
  platforms: PlatformStatus[];
  ads: AdWithAnalysis[];
  total_ads: number;
  playbook: Playbook;
  timings: Timings;
  markdown: string;
  notices: string[];
}

export interface BrandSummary {
  product: string;
  target_buyer: string;
  value_prop: string;
}

export type CompetitorMatch = 'direct' | 'adjacent' | 'reseller' | 'unclassified';

export interface CompetitorSampleAd {
  id: string;
  platform: Platform;
  /** Headline or the first words of the ad copy, as observed in the search results. */
  excerpt: string;
  started_at: string | null;
  url: string | null;
}

/** Evidence gathered from the category ad search. Computed in code — never written by the model. */
export interface CompetitorEvidence {
  /** Search phrases that returned ads for this advertiser. */
  phrases: string[];
  /** Distinct active ads seen in the sampled search results. */
  ads_found: number;
  /** Distinct creative groups (Meta collation ids, ad id fallback). */
  creative_groups: number;
  platforms: Platform[];
  /** Longest confirmed active run, in days, among the observed ads. */
  longest_days: number | null;
  longest_started_at: string | null;
  /** False when the advertiser had no first-party website link (domain is then an internal key). */
  domain_known: boolean;
  samples: CompetitorSampleAd[];
}

/**
 * Live-ad check for a competitor named on the web: `observed` (active ads found under its own name or domain),
 * `none` (every check answered, no active ads), `unverified` (the checks couldn't run).
 */
export type CompetitorActivity = 'observed' | 'none' | 'unverified';

/** Why a web search named this competitor, and the pages that support it (model-written `why`, cited pages). */
export interface CompetitorWebSource {
  why: string;
  sources: { url: string; title: string | null }[];
}

export interface CompetitorSuggestion {
  name: string;
  domain: string;
  reason: string;
  /** Classification from the evidence pass; absent for competitors added by hand. */
  match?: CompetitorMatch | null;
  /** Meta Ad Library page id when known, so the teardown fetches that exact page. */
  meta_page_id?: string | null;
  evidence?: CompetitorEvidence | null;
  /** How it was found: named in a web search, seen advertising on the category's phrases, or both. */
  found_via?: ('web' | 'ads')[];
  /** Live-ad check (always set for competitors named on the web; ad-library finds are advertisers by definition). */
  activity?: CompetitorActivity;
  web?: CompetitorWebSource | null;
  /** Exact profiles the user picked for this competitor (profile search). */
  profiles?: BrandProfiles | null;
}

/** A creative brief written from the user's saved ads (POST /api/brief). */
export interface BriefResult {
  headline: string;
  summary: string;
  hooks: { hook: string; why: string }[];
  angles: string[];
  tests: { hook: string; format: string; why: string }[];
  markdown: string;
  mode: 'demo' | 'live';
}

export interface DiscoverResult {
  mode: 'demo' | 'live';
  my_domain: string;
  brand_summary: BrandSummary;
  competitors: CompetitorSuggestion[];
  timings: { total_ms: number; model: string };
  notices: string[];
  /** Category search phrases used (live discovery). */
  phrases?: string[];
  /** Country code searched ('ALL' or ISO-3166 alpha-2). */
  country?: string;
  /** Platforms searched for advertisers. */
  platforms?: Platform[];
  /** ISO time the evidence was gathered. */
  checked_at?: string;
}

/** Compact advertising evidence for a streamed discovery row (no samples; the `done` result has the full set). */
export interface DiscoverPreviewEvidence {
  platforms: Platform[];
  ads_found: number;
  longest_days: number | null;
  /** Category phrases it matched (ad-library finds). */
  phrases: number;
}

/** A competitor as it streams in during a discovery run. The run's `done` result replaces every preview row. */
export interface DiscoverPreview {
  name: string;
  /** Registrable domain, or an internal key when `domain_known` is false. */
  domain: string;
  domain_known: boolean;
  match: CompetitorMatch;
  found_via: ('web' | 'ads')[];
  /** Absent on a web find whose live-ad check hasn't landed yet (`discover_checked` fills it). */
  activity?: CompetitorActivity;
  evidence?: DiscoverPreviewEvidence;
}

export interface CompareBrand {
  brand: BrandInfo;
  teardown: TeardownResult;
}

export interface Gap {
  title: string;
  why_open: string;
  hook_to_test: string;
  format: string;
  evidence: string;
}

export interface CompareResult {
  mode: 'demo' | 'live';
  my_domain: string;
  brand_summary: BrandSummary;
  competitors: CompareBrand[];
  total_ads: number;
  gaps: Gap[];
  /** Prompt version that wrote `gaps`; absent on comparisons saved before it existed. */
  gaps_version?: string;
  timings: Timings;
  markdown: string;
  notices: string[];
}

export interface DiffResult {
  mode: 'demo' | 'live';
  brand: BrandInfo;
  fetched_at: string;
  previous_at: string | null;
  has_previous: boolean;
  new_ads: Ad[];
  stopped_ads: Ad[];
  still_active: number;
  markdown: string;
  notices: string[];
}

export interface FetchAdsResult {
  mode: 'demo' | 'live';
  brand: BrandInfo;
  fetched_at: string;
  cache: CacheInfo;
  platforms: PlatformStatus[];
  ads: Ad[];
  total_ads: number;
  notices: string[];
}

/** Events emitted by the streaming engine (SSE + shared with the dashboard). */
export type EngineEvent =
  | { type: 'stage'; stage: 'cache_check' | 'fetching' | 'transcripts' | 'analyzing' | 'synthesizing' | 'done'; message: string }
  | { type: 'cache'; hit: boolean; age_seconds: number | null }
  | { type: 'platform'; status: PlatformStatus }
  | { type: 'ads'; ads: AdWithAnalysis[] }
  | { type: 'analysis'; ad_id: string; analysis: AdAnalysis; latency_ms: number; cached: boolean }
  /**
   * Ads that turned out to have nothing to read after enrichment (no breakdown will come — stop showing
   * "Analyzing…"), plus the waiting ads that took their analysis slots instead (now queued).
   */
  | { type: 'analysis_skipped'; ad_ids: string[]; backfilled_ad_ids?: string[] }
  | { type: 'playbook'; playbook: Playbook; latency_ms: number }
  | { type: 'discover'; result: DiscoverResult }
  /** Discovery progress (discover runs): the plan, then rows as each source answers, then per-competitor ad checks. */
  | { type: 'discover_plan'; brand_summary: BrandSummary; phrases: string[]; web_search: boolean; ad_search: boolean; max_results?: number }
  | { type: 'discover_candidates'; source: 'web' | 'ads'; competitors: DiscoverPreview[]; checking?: boolean; failed?: boolean }
  | { type: 'discover_checked'; domain: string; activity: CompetitorActivity; evidence: DiscoverPreviewEvidence }
  | { type: 'competitor_start'; domain: string; name: string }
  | { type: 'competitor_done'; domain: string; teardown: TeardownResult }
  | { type: 'competitor_error'; domain: string; message: string }
  | { type: 'gaps'; gaps: Gap[] }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string }
  | { type: 'done'; result: TeardownResult | CompareResult | DiscoverResult | DiffResult | FetchAdsResult };

export type EngineEmit = (event: EngineEvent) => void | Promise<void>;

export interface AppConfig {
  demo_default: boolean;
  demo_mode_env: boolean;
  has_scrapecreators_key: boolean;
  has_ai_key: boolean;
  ai_provider: string;
  ai_provider_label: string;
  model: string;
  concurrency: number;
  cache_ttl_hours: number;
  live_daily_run_limit: number;
  /** Why live mode can't run (e.g. an unknown AI_PROVIDER); null when the config is fine. Demo still works. */
  config_error: string | null;
  platforms: Platform[];
  demo_brands: { query: string; name: string; domain: string; category: string }[];
  version: string;
}

/* ------------------------------------------------------------------ */
/* Durable runs (POST /api/runs)                                       */
/* ------------------------------------------------------------------ */

export type RunKind = 'teardown' | 'compare' | 'discover';
export type RunState = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

/** What POST /api/runs returns, GET /api/runs/:id serves, and GET /api/runs/:id/events ends with. */
export interface RunRecord {
  id: string;
  kind: RunKind;
  status: RunState;
  input: Record<string, unknown>;
  demo: boolean;
  /** Present once status is 'done'. */
  result: TeardownResult | CompareResult | DiscoverResult | null;
  error: string | null;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
  /** SSE stream of the run's events (replay + live), resumable with Last-Event-ID. */
  events_url: string;
  /** True when this request reopened a recent finished identical run instead of starting one (0 credits, 0 AI calls). */
  reused?: boolean;
}

/* ------------------------------------------------------------------ */
/* Tracking: track a brand → see what's new                            */
/* ------------------------------------------------------------------ */

/** One row of GET /api/brands. */
export interface BrandListEntry {
  id: string;
  query: string;
  domain: string | null;
  display_name: string | null;
  last_fetched_at: string | null;
  /** When the daily tracked refresh last checked this brand (null = not yet). */
  last_refreshed_at: string | null;
  tracked: boolean;
  /** Ads new to the index in the last 7 days (the brand's first fetch per platform is the baseline, never "new"). */
  new_ads_7d: number;
  profiles?: BrandProfiles | null;
}

/** What changed for one brand in the last `days` days (GET /api/brands/:id/changes; read from D1, 0 credits). */
export interface BrandChanges {
  mode: 'demo' | 'live';
  brand: { id: string; name: string; domain: string | null };
  days: number;
  /** Start of the window (ISO). */
  since: string;
  tracked: boolean;
  last_refreshed_at: string | null;
  last_fetched_at: string | null;
  /** Ads first seen in the window, newest first (capped; see new_total). */
  new_ads: AdWithAnalysis[];
  /** Ads that stopped running in the window, most recent first (capped; see stopped_total). */
  stopped_ads: AdWithAnalysis[];
  new_total: number;
  stopped_total: number;
  notices: string[];
}

/** track_brand / PUT /api/brands/:id/track. */
export interface TrackResult {
  mode: 'demo' | 'live';
  brand_id: string;
  tracked: boolean;
  tracked_count: number;
  tracked_limit: number;
  message: string;
}

/** whats_new: new and stopped ads across tracked brands (or one brand). */
export interface WhatsNewResult {
  mode: 'demo' | 'live';
  days: number;
  since: string;
  brands: BrandChanges[];
  total_new: number;
  total_stopped: number;
  markdown: string;
  notices: string[];
}

/* ------------------------------------------------------------------ */
/* Index search (GET /api/search, GET /api/index/stats, MCP search_ads) */
/* ------------------------------------------------------------------ */

/** The brand an indexed ad was saved under. `query` reopens its audit. */
export interface IndexBrandRef {
  id: string;
  name: string;
  query: string;
  domain: string | null;
}

export interface IndexSearchHit {
  ad: AdWithAnalysis;
  brand: IndexBrandRef;
}

/** `all` = every term matched; `any` = nothing matched every term, so ads matching some are shown; `browse` = no query. */
export type IndexSearchMatch = 'all' | 'any' | 'browse';
export type IndexSearchSort = 'relevance' | 'longest' | 'newest';

export interface IndexSearchResult {
  mode: 'demo' | 'live';
  query: string;
  match: IndexSearchMatch;
  sort: IndexSearchSort;
  /** Ads matching the query and filters (results is one page of them). */
  total: number;
  limit: number;
  offset: number;
  results: IndexSearchHit[];
  took_ms: number;
  /** Searching reads the saved index only — never an ad library or the AI. */
  credits_used: 0;
  notices: string[];
}

export interface IndexStats {
  mode: 'demo' | 'live';
  ads: number;
  active: number;
  brands: number;
  /** Ads with an AI breakdown saved. */
  analyzed: number;
  platforms: Partial<Record<Platform, number>>;
  formats: Partial<Record<MediaType, number>>;
  /** Most recent time an indexed ad was seen live (ISO), null for an empty index. */
  updated_at: string | null;
}
