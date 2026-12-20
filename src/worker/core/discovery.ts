/**
 * Competitor discovery: find the brand's competitors and show which of them are running ads.
 *
 * Two sources, run side by side, then merged by registrable domain / name:
 *   A. Named on the web: one OpenRouter call with the web search server tool (Exa, ≤2 searches of 10 results) names
 *      up to 12 competitors with cited pages (cached 7 days). Each is then checked for live ads — Google by domain,
 *      LinkedIn and Meta by name, counted only when the ads' landing domain or advertiser name matches. The
 *      check never writes to the ad store. Relevance (direct/adjacent) stays the web call's; activity is
 *      `observed` / `none` / `unverified`.
 *   B. Seen advertising in the category (the original pipeline, below).
 *
 * Pipeline B (bounded; every paid call is reserved from the run's shared SubrequestBudget):
 *   1. Search planner (AI): homepage text (≤3 requests) → brand summary + business type + 4 category phrases.
 *   2. Keyword search per phrase: Meta Ad Library (exact phrase, most recent, ACTIVE) and LinkedIn (B2B gets more
 *      LinkedIn searches, B2C gets more Meta). One page each. If fewer than 5 plausible advertisers turn up,
 *      the strongest phrase is retried once with relaxed matching (keyword_unordered).
 *   3. Score advertisers in code: phrases matched, creative groups, longest running, extra platforms, own domain.
 *   4. Evidence classifier (AI): sorts the top 20 into direct / adjacent / reseller / marketplace / publisher /
 *      irrelevant. The model only classifies ids and cites ad ids it was shown — it never adds advertisers or
 *      writes numbers. Evidence strings are generated here, deterministically. When the classifier is
 *      unavailable every candidate stays `unclassified` (listed, unchecked).
 *
 * Progress streams through `deps.emit` (discover runs): `discover_plan` once the summary is known, then
 * `discover_candidates` as each source answers and `discover_checked` per web find as its ad check lands. Events
 * are previews only — the returned result is the source of truth and replaces them.
 *
 * Caches live in D1 (`analyses` table, versioned keys): planner 7 days, per-phrase observations 24h (empty 1h,
 * never failures), discovery result 24h (empty 1h; degraded runs are never cached). `fresh` bypasses all of them.
 * A profiles map (domain → name + Meta page id, keyed by input + country + platforms) is kept for compare so the
 * teardown can fetch the exact Meta page.
 */
import type {
  BrandSummary,
  CompetitorActivity,
  CompetitorEvidence,
  CompetitorMatch,
  CompetitorSampleAd,
  CompetitorSuggestion,
  DiscoverPreview,
  DiscoverPreviewEvidence,
  DiscoverResult,
  EngineEmit,
  EngineEvent,
  Platform,
} from '../../shared/types';
import type { RuntimeConfig } from '../env';
import { countryName } from '../../shared/countries';
import { DAY_MS, normalizeDomain, slugifyBrand } from '../../shared/format';
import { classifyCandidates, findCompetitorsOnWeb, planSearch, PROMPT_VERSION, type ClassifyCandidate, type WebCitation } from './ai';
import type { ClassifyAi } from '../../shared/schemas';
import { mapPool, nowIso, type SubrequestBudget } from './concurrency';
import { getAnalysisCache, putAnalysisCache } from './d1';
import {
  fetchHomepageText,
  registrableDomain,
  searchLinkedinAdLibrary,
  searchMetaAdLibrary,
  type LinkedinSearchAd,
  type MetaSearchAd,
} from './scrapecreators';

export interface DiscoveryDeps {
  cfg: RuntimeConfig;
  db: D1Database;
  /** AI provider key — only ever sent to the AI endpoint. */
  aiKey: string;
  /** ScrapeCreators key — only ever sent to the ad-library API. */
  scKey: string;
  budget: SubrequestBudget;
  fresh: boolean;
  country: string;
  /** Selected platforms: Meta / LinkedIn are keyword-searched; Google / LinkedIn / Meta are used to check web finds. */
  platforms: Platform[];
  /**
   * Live-ad check for competitors named on the web (engine-provided; omitted → web finds stay `unverified`).
   * `onChecked` is called as each competitor's check finishes, before the whole batch resolves.
   */
  verify?: (
    targets: VerifyTarget[],
    platforms: Platform[],
    onChecked?: (domain: string, activity: VerifiedActivity) => void | Promise<void>,
  ) => Promise<Map<string, VerifiedActivity>>;
  /** Progress for a streaming caller (discover runs). Best-effort: a failing emit never fails discovery. */
  emit?: EngineEmit;
}

/** A competitor named on the web, to be checked for live ads. */
export interface VerifyTarget {
  name: string;
  /** Registrable domain (the identity Google is looked up by, and LinkedIn/Meta ads are matched against). */
  domain: string;
}

/** What the live-ad check saw for one competitor, computed in code from ads that matched its identity. */
export interface VerifiedActivity {
  status: CompetitorActivity;
  /** Platforms where matching active ads were seen. */
  platforms: Platform[];
  ads_found: number;
  longest_days: number | null;
  longest_started_at: string | null;
  samples: CompetitorSampleAd[];
}

export interface DiscoveryOutput {
  brand_summary: BrandSummary;
  phrases: string[];
  competitors: CompetitorSuggestion[];
  notices: string[];
  /** True when a search failed or was skipped — callers must not cache the result. */
  degraded: boolean;
}

const SEARCH_CONCURRENCY = 4;
const PLANNER_TTL_MS = 7 * DAY_MS;
const EMPTY_TTL_MS = 3_600_000; // an empty result (search or discovery) is retried after an hour, not 24
const MAX_PHRASES = 4;
const SHORTLIST = 20;
const MAX_RESULTS = 15;
/** Competitors kept from the web call (each costs a live-ad check: one call per platform, VERIFY_CONCURRENCY at once). */
const MAX_WEB_FINDS = 12;
const WEB_TTL_MS = 7 * DAY_MS;
const MAX_ADS_PER_SEARCH = 80;
/** scGet retries once on 5xx/network errors, so one search call can cost two subrequests. */
const SEARCH_COST = 2;
/** One AI call: aiJson retries once on invalid JSON, so a call can cost two subrequests. */
const AI_CALL_COST = 2;
/** Homepage fetch ceiling for discovery (apex + one redirect, then www). */
const HOMEPAGE_COST = 3;

/** Platforms discovery uses: Meta + LinkedIn (keyword search and checks) and Google (checks by domain). */
export function resolveDiscoveryPlatforms(list?: readonly string[] | null): Platform[] {
  if (!list || list.length === 0) return ['meta', 'google', 'linkedin'];
  const wanted = new Set(list.map((p) => String(p).trim().toLowerCase()));
  return (['meta', 'google', 'linkedin'] as Platform[]).filter((p) => wanted.has(p));
}

/* ------------------------------------------------------------------ */
/* Cache keys + readers                                                */
/* ------------------------------------------------------------------ */

const normPhrase = (p: string): string => p.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Stable cache identity for a discovery input. A domain keeps its full hostname; a niche description is
 * hashed (FNV-1a + length) so non-Latin text and punctuation-sensitive inputs ("C++ courses" vs "C# courses")
 * never collide on a slug.
 */
export function inputKey(input: string): string {
  const domain = normalizeDomain(input);
  if (domain) return `dom:${domain}`;
  const norm = input.trim().toLowerCase().replace(/\s+/g, ' ');
  let h = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `niche:${h.toString(36)}-${norm.length}`;
}

export function discoveryCacheKey(cfg: RuntimeConfig, input: string, country: string, platforms: Platform[]): string {
  return `discover:${inputKey(input)}:${country}:${[...platforms].sort().join('+')}:${cfg.model}:${PROMPT_VERSION}:r8`;
}
export const planCacheKey = (cfg: RuntimeConfig, input: string): string => `plan:${inputKey(input)}:${cfg.model}:${PROMPT_VERSION}`;
const obsKey = (platform: Platform, phrase: string, country: string, mode: string): string => `obs3:${platform}:${normPhrase(phrase)}:${country}:${mode}`;
const profilesKey = (input: string, country: string): string => `profiles:${inputKey(input)}:${country}`;
// web2: 12 finds (was 8), two searches of 10 results, company names rather than product names.
const webKey = (cfg: RuntimeConfig, input: string, country: string): string => `web2:${inputKey(input)}:${country}:${cfg.model}:${PROMPT_VERSION}`;

export interface DiscoveredProfile {
  name: string;
  meta_page_id?: string | null;
  /** When this entry was last confirmed by a discovery (entries expire individually). */
  at?: number;
}

/** domain → name + Meta page id from the last discovery for this input + country (24h TTL). */
export async function readDiscoveredProfiles(db: D1Database, input: string, country: string, ttlHours: number): Promise<Map<string, DiscoveredProfile>> {
  const out = new Map<string, DiscoveredProfile>();
  try {
    const saved = await getAnalysisCache<Record<string, DiscoveredProfile>>(db, profilesKey(input, country));
    if (!saved || Date.now() - Date.parse(saved.created_at) >= ttlHours * 3_600_000) return out;
    const cutoff = Date.now() - ttlHours * 3_600_000;
    for (const [domain, p] of Object.entries(saved.result ?? {})) {
      if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
      if (p.at != null && p.at < cutoff) continue; // stale entry: this advertiser wasn't in recent results
      out.set(domain, p);
    }
  } catch (err) {
    console.error('[xrayads] could not read discovery profiles', err);
  }
  return out;
}

/** Brand summary from the last search plan for this input (grounded in the homepage) — used by compare. */
export async function readPlannedSummary(db: D1Database, cfg: RuntimeConfig, input: string): Promise<BrandSummary | null> {
  try {
    const saved = await getAnalysisCache<{ brand_summary?: BrandSummary }>(db, planCacheKey(cfg, input));
    if (!saved || Date.now() - Date.parse(saved.created_at) >= PLANNER_TTL_MS) return null;
    return saved.result?.brand_summary ?? null;
  } catch {
    return null;
  }
}

/** Discovery result cache. Empty results expire after an hour so a quiet category is retried sooner. */
export async function readDiscoveryCache(db: D1Database, key: string, ttlHours: number): Promise<DiscoverResult | null> {
  try {
    const saved = await getAnalysisCache<DiscoverResult>(db, key);
    if (!saved?.result?.brand_summary) return null;
    const age = Date.now() - Date.parse(saved.created_at);
    const ttl = (saved.result.competitors?.length ?? 0) === 0 ? EMPTY_TTL_MS : ttlHours * 3_600_000;
    return age < ttl ? saved.result : null;
  } catch (err) {
    console.error('[xrayads] could not read discovery cache', err);
    return null;
  }
}

export async function writeDiscoveryCache(db: D1Database, key: string, result: DiscoverResult): Promise<void> {
  try {
    await putAnalysisCache(db, key, result.timings.total_ms, result, null, nowIso());
  } catch (err) {
    console.error('[xrayads] could not write discovery cache', err);
  }
}

async function readCached<T>(db: D1Database, key: string, ttlMs: number): Promise<T | null> {
  try {
    const saved = await getAnalysisCache<T>(db, key);
    if (!saved) return null;
    return Date.now() - Date.parse(saved.created_at) < ttlMs ? saved.result : null;
  } catch {
    return null;
  }
}

/** Observation cache: a phrase that found ads is kept 24h; a phrase that found nothing is retried after 1h. */
async function readObs<T extends { ads: unknown[] }>(db: D1Database, key: string, ttlMs: number): Promise<T | null> {
  try {
    const saved = await getAnalysisCache<T>(db, key);
    if (!saved) return null;
    const age = Date.now() - Date.parse(saved.created_at);
    const ttl = saved.result.ads.length === 0 ? EMPTY_TTL_MS : ttlMs;
    return age < ttl ? saved.result : null;
  } catch {
    return null;
  }
}

async function writeCached(db: D1Database, key: string, value: unknown): Promise<void> {
  try {
    await putAnalysisCache(db, key, null, value, null, nowIso());
  } catch (err) {
    console.error('[xrayads] could not write discovery cache entry', err);
  }
}

/* ------------------------------------------------------------------ */
/* Observations + aggregation                                          */
/* ------------------------------------------------------------------ */

const excerptOf = (text: string, max = 260): string => text.replace(/\s+/g, ' ').trim().slice(0, max);
/** Case- and separator-insensitive brand label: "Liquid Death" and liquiddeath.com both → liquiddeath. */
const squash = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Brands that show up in category searches but are never a competitor to compare against. */
const NON_COMPETITOR_RE =
  /\b(amazon|ebay|walmart|etsy|aliexpress|temu|shein|target|best buy|costco|flipkart|g2|capterra|trustpilot|reddit|youtube|facebook|instagram|tiktok|linkedin|pinterest|forbes|nytimes|wikipedia|medium|shopify|godaddy|wix|squarespace)\b/i;

interface AdObs {
  id: string;
  platform: Platform;
  started_at: string | null;
  excerpt: string;
  url: string | null;
}

interface Group {
  metaPageId: string | null;
  names: string[];
  domainVotes: Map<string, number>;
  platforms: Set<Platform>;
  /** Keyed by `${platform}:${adId}` so identical ids from different platforms never collapse. */
  ads: Map<string, AdObs>;
  /** `${platform}:${collationId || adId}` — distinct creative groups. */
  groups: Set<string>;
  phrases: Set<string>;
}

interface Candidate extends Group {
  /** First-party website domain, when an ad linked to one. */
  domain: string | null;
  score: number;
  longestDays: number | null;
  longestStartedAt: string | null;
}

function daysSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / DAY_MS));
}

/** Most-voted domain; ties broken by name so concurrent results never change the pick. */
function topDomain(votes: Map<string, number>): string | null {
  let best: string | null = null;
  let n = 0;
  for (const d of [...votes.keys()].sort()) {
    const c = votes.get(d) ?? 0;
    if (c > n) {
      best = d;
      n = c;
    }
  }
  return best;
}

function emptyGroup(metaPageId: string | null, platform: Platform): Group {
  return { metaPageId, names: [], domainVotes: new Map(), platforms: new Set([platform]), ads: new Map(), groups: new Set(), phrases: new Set() };
}

function mergeInto(target: Group, src: Group): void {
  for (const n of src.names) if (!target.names.includes(n)) target.names.push(n);
  for (const [dom, c] of src.domainVotes) target.domainVotes.set(dom, (target.domainVotes.get(dom) ?? 0) + c);
  for (const p of src.platforms) target.platforms.add(p);
  for (const [id, ad] of src.ads) if (!target.ads.has(id)) target.ads.set(id, ad);
  for (const gr of src.groups) target.groups.add(gr);
  for (const ph of src.phrases) target.phrases.add(ph);
}

function scoreGroup(g: Group, domain: string | null, now: number): Candidate {
  let longestDays: number | null = null;
  let longestStartedAt: string | null = null;
  for (const ad of g.ads.values()) {
    const d = daysSince(ad.started_at, now);
    if (d == null) continue;
    if (longestDays == null || d > longestDays) {
      longestDays = d;
      longestStartedAt = ad.started_at;
    }
  }
  // Deterministic score (Codex-reviewed): saturating so one huge advertiser can't crowd out niche specialists.
  const phrasePts = Math.min(9, 3 * g.phrases.size);
  const groupPts = Math.min(5, 2 * Math.log(1 + g.groups.size));
  const daysPts = longestDays != null ? Math.min(3, longestDays / 30) : 0;
  const platformPts = Math.min(4, 2 * Math.max(0, g.platforms.size - 1));
  const destPts = domain ? 2 : 0;
  return {
    ...g,
    domain,
    score: phrasePts + groupPts + daysPts + platformPts + destPts,
    longestDays,
    longestStartedAt,
  };
}

function aggregate(meta: { phrase: string; ads: MetaSearchAd[] }[], linkedin: { phrase: string; ads: LinkedinSearchAd[] }[], ownRegistrable: string | null, now: number): Candidate[] {
  const metaGroups = new Map<string, Group>();
  for (const { phrase, ads } of meta) {
    for (const ad of ads) {
      if (!ad.is_active) continue;
      const key = ad.page_id || `name:${ad.page_name.toLowerCase()}`;
      if (!key || key === 'name:') continue;
      let g = metaGroups.get(key);
      if (!g) {
        g = emptyGroup(ad.page_id || null, 'meta');
        metaGroups.set(key, g);
      }
      if (ad.page_name && !g.names.includes(ad.page_name)) g.names.push(ad.page_name);
      g.phrases.add(phrase);
      g.groups.add(`meta:${ad.collation_id || ad.ad_id}`);
      const adKey = `meta:${ad.ad_id}`;
      if (!g.ads.has(adKey)) {
        // Vote once per unique ad, not once per phrase it appeared under.
        if (ad.domain) g.domainVotes.set(ad.domain, (g.domainVotes.get(ad.domain) ?? 0) + 1);
        g.ads.set(adKey, {
          id: ad.ad_id,
          platform: 'meta',
          started_at: ad.started_at,
          excerpt: excerptOf(ad.headline || ad.copy || ''),
          url: ad.ad_library_url,
        });
      }
    }
  }

  const liGroups = new Map<string, Group>();
  for (const { phrase, ads } of linkedin) {
    for (const ad of ads) {
      if (!ad.is_active) continue; // LinkedIn returns historical ads too; only currently-running ones count
      const name = ad.advertiser.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      let g = liGroups.get(key);
      if (!g) {
        g = emptyGroup(null, 'linkedin');
        liGroups.set(key, g);
      }
      if (!g.names.includes(name)) g.names.push(name);
      g.phrases.add(phrase);
      g.groups.add(`linkedin:${ad.ad_id}`);
      const adKey = `linkedin:${ad.ad_id}`;
      if (!g.ads.has(adKey)) {
        if (ad.domain) g.domainVotes.set(ad.domain, (g.domainVotes.get(ad.domain) ?? 0) + 1);
        g.ads.set(adKey, {
          id: ad.ad_id,
          platform: 'linkedin',
          started_at: ad.started_at,
          excerpt: excerptOf(ad.headline || ad.copy || ''),
          url: ad.ad_library_url,
        });
      }
    }
  }

  // Merge identities only on convincing first-party domain evidence (same website domain).
  // Order is deterministic: Meta pages by id, then LinkedIn advertisers by name.
  const byDomain = new Map<string, Group>();
  const orderedMeta = [...metaGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [, g] of orderedMeta) {
    const d = topDomain(g.domainVotes);
    if (d && !byDomain.has(d)) byDomain.set(d, g);
  }
  for (const key of [...liGroups.keys()].sort()) {
    const g = liGroups.get(key)!;
    const d = topDomain(g.domainVotes);
    const target = d ? byDomain.get(d) : undefined;
    if (target) {
      mergeInto(target, g);
      liGroups.delete(key);
    } else if (d) {
      byDomain.set(d, g);
    }
  }

  // Consolidate groups that share a real domain (e.g. two Meta pages linking to the same site): one row, one
  // checkbox, one profile. The group with more ads keeps its name and Meta page id.
  const all = [...metaGroups.values(), ...liGroups.values()].sort((a, b) => b.ads.size - a.ads.size || (a.names[0] ?? '').localeCompare(b.names[0] ?? ''));
  const byRealDomain = new Map<string, Group>();
  const merged: Group[] = [];
  for (const g of all) {
    const d = topDomain(g.domainVotes);
    const existing = d ? byRealDomain.get(d) : undefined;
    if (existing) {
      mergeInto(existing, g);
    } else {
      if (d) byRealDomain.set(d, g);
      merged.push(g);
    }
  }

  // Own-brand identity: the registrable domain's label ("shop.example.co.uk" → example), compared with the
  // candidate's registrable domain and its squashed page name ("Liquid Death" = liquiddeath.com).
  const ownSquash = ownRegistrable ? squash(ownRegistrable.split('.')[0] ?? '') : '';
  const candidates: Candidate[] = [];
  for (const g of merged) {
    const c = scoreGroup(g, topDomain(g.domainVotes), now);
    if (c.domain && ownRegistrable && c.domain === ownRegistrable) continue; // never the user's own brand
    if (ownSquash && squash(c.names[0] ?? '') === ownSquash) continue;
    if (NON_COMPETITOR_RE.test(`${c.names[0] ?? ''} ${c.domain ?? ''}`)) continue;
    if (c.ads.size === 0) continue;
    // A LinkedIn-only advertiser with no website link is a person's (or a VC's) promoted post, not a competitor.
    if (c.platforms.size === 1 && c.platforms.has('linkedin') && !c.domain) continue;
    candidates.push(c);
  }
  // Deterministic order: score desc, then name.
  candidates.sort((a, b) => b.score - a.score || (a.names[0] ?? '').localeCompare(b.names[0] ?? ''));
  return candidates;
}

/** Top 20 by score, keeping up to 3 slots for strong single-phrase specialists (long-running, real creative set). */
function shortlist(candidates: Candidate[]): Candidate[] {
  const list = candidates.slice(0, SHORTLIST);
  const isSpecialist = (c: Candidate): boolean => c.phrases.size === 1 && (c.longestDays ?? 0) >= 30 && c.groups.size >= 2;
  const want = 3;
  const have = (): number => list.filter(isSpecialist).length;
  if (have() < want) {
    for (const cand of candidates.slice(SHORTLIST).filter(isSpecialist)) {
      if (have() >= want) break;
      // Replace the weakest non-specialist at the tail of the shortlist.
      let idx = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (!isSpecialist(list[i]!)) {
          idx = i;
          break;
        }
      }
      if (idx < 0) break;
      list[idx] = cand;
    }
    list.sort((a, b) => b.score - a.score || (a.names[0] ?? '').localeCompare(b.names[0] ?? ''));
  }
  return list;
}

function samplesOf(c: Candidate, n: number): CompetitorSampleAd[] {
  return [...c.ads.values()]
    .sort((a, b) => {
      const ta = a.started_at ? Date.parse(a.started_at) : Number.POSITIVE_INFINITY;
      const tb = b.started_at ? Date.parse(b.started_at) : Number.POSITIVE_INFINITY;
      return ta - tb || a.id.localeCompare(b.id); // oldest first = longest running first
    })
    .slice(0, n)
    .map((a) => ({ id: a.id, platform: a.platform, excerpt: a.excerpt, started_at: a.started_at, url: a.url }));
}

const PLATFORM_WORD: Record<string, string> = { meta: 'Meta', linkedin: 'LinkedIn', google: 'Google', tiktok: 'TikTok' };

/** Deterministic, human-readable evidence line — also the `reason` used by API/MCP output. */
export function evidenceLine(platforms: Platform[], adsFound: number, phrases: number, longestDays: number | null): string {
  const parts: string[] = [platforms.map((p) => PLATFORM_WORD[p] ?? p).join(' + ')];
  parts.push(`${adsFound} active ad${adsFound === 1 ? '' : 's'} found`);
  parts.push(`across ${phrases} phrase${phrases === 1 ? '' : 's'}`);
  if (longestDays != null) parts.push(`longest running ${longestDays} day${longestDays === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** Internal key for an advertiser with no website link: stable (page id / ad id) and platform-qualified. */
function syntheticDomain(c: Candidate, used: Set<string>): string {
  const slug = slugifyBrand(c.names[0] ?? 'advertiser');
  const meta = c.platforms.has('meta');
  const anchor = meta ? (c.metaPageId ?? 'p') : ([...c.ads.values()][0]?.id ?? 'a');
  const tld = meta ? 'fb' : 'li';
  let domain = `${slug}-${anchor}.${tld}`;
  for (let n = 2; used.has(domain); n++) domain = `${slug}-${anchor}-${n}.${tld}`;
  return domain;
}

/** Evidence line for a competitor named on the web — built from the live-ad check, never from model text. */
function activityLine(activity: CompetitorActivity, ev: CompetitorEvidence): string {
  if (activity === 'unverified') return "Named on the web · couldn't check its ads this time";
  if (activity === 'none' || ev.ads_found === 0) return 'Named on the web · no active ads found';
  const parts = [ev.platforms.map((p) => PLATFORM_WORD[p] ?? p).join(' + '), `${ev.ads_found} active ad${ev.ads_found === 1 ? '' : 's'} found`];
  if (ev.longest_days != null) parts.push(`longest running ${ev.longest_days} day${ev.longest_days === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** A competitor the web call named, after domain clean-up, with its live-ad check. */
interface WebFind {
  name: string;
  domain: string;
  relation: 'direct' | 'adjacent';
  why: string;
  sources: WebCitation[];
  activity: VerifiedActivity | null;
}

type NamedCompetitor = Omit<WebFind, 'activity'>;

/** Words that belong to a company's name ("Fireworks AI", "Modal Labs", "Acme Inc."), not to a product line. */
const NAME_SUFFIX_RE = /^(ai|inc\.?|llc|ltd\.?|labs?|co\.?|corp\.?|hq|io|app|technologies)$/i;
/** Words that mark a product line ("… Inference Endpoints", "… Serverless", "… API"). */
const PRODUCT_WORD_RE = /^(inference|endpoints?|apis?|platform|cloud|serverless|studio|suite|hub|console|engine|workspace|gpus?|compute|hosting|sdk|models?|deployments?|managed|services?|enterprise)$/i;

/**
 * The company name when the web call returned a product line: "Hugging Face Inference Endpoints" on
 * huggingface.co → "Hugging Face". Trims only when a leading run of words spells the domain's label AND the rest
 * reads as a product ("United Airlines" on united.com stays); name suffixes stay ("Fireworks AI Platform" →
 * "Fireworks AI"). The name is what LinkedIn and Meta are checked by, so a product name would miss the ads.
 */
export function companyNameOf(name: string, domain: string): string {
  const label = squash(domain.split('.')[0] ?? '');
  const words = name.split(' ').filter(Boolean);
  if (!label || words.length < 2) return name;
  for (let i = 1; i < words.length; i++) {
    if (squash(words.slice(0, i).join(' ')) !== label) continue;
    let j = i;
    while (j < words.length && NAME_SUFFIX_RE.test(words[j]!)) j++;
    return words.slice(j).some((w) => PRODUCT_WORD_RE.test(w)) ? words.slice(0, j).join(' ') : name;
  }
  return name;
}

/**
 * Names from the web call → clean registrable domains, minus the user's own brand, platforms/marketplaces and
 * duplicates. Source links must be http(s); when the provider returned citations, only cited pages are kept.
 */
function cleanNamed(
  list: { name: string; domain: string; relation: 'direct' | 'adjacent'; why: string; source_urls: string[] }[],
  citations: WebCitation[],
  ownRegistrable: string | null,
): NamedCompetitor[] {
  const ownSquash = ownRegistrable ? squash(ownRegistrable.split('.')[0] ?? '') : '';
  const cited = new Map(citations.map((c) => [c.url.replace(/[#?].*$/, '').replace(/\/+$/, ''), c]));
  const out: NamedCompetitor[] = [];
  const seen = new Set<string>();
  for (const c of list) {
    const host = normalizeDomain(c.domain);
    const domain = host ? registrableDomain(host) : null;
    const named = c.name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!domain || !named || seen.has(domain)) continue;
    const name = companyNameOf(named, domain);
    // A trimmed product line ("Hugging Face Inference Endpoints") moves into `why` unless it already says it.
    const product = named.slice(name.length).trim().toLowerCase();
    const why = name !== named && !c.why.toLowerCase().includes(product) ? (c.why ? `${named}: ${c.why}` : named).slice(0, 200) : c.why;
    if (ownRegistrable && domain === ownRegistrable) continue;
    if (ownSquash && (squash(name) === ownSquash || squash(domain.split('.')[0] ?? '') === ownSquash)) continue;
    if (NON_COMPETITOR_RE.test(`${name} ${domain}`)) continue;
    seen.add(domain);
    const sources: WebCitation[] = [];
    for (const raw of c.source_urls) {
      if (!/^https?:\/\//i.test(raw) || sources.length >= 2) continue;
      const hit = cited.get(raw.replace(/[#?].*$/, '').replace(/\/+$/, ''));
      if (citations.length > 0 && !hit) continue;
      sources.push({ url: raw.slice(0, 500), title: hit?.title ?? null });
    }
    out.push({ name, domain, relation: c.relation, why, sources });
    if (out.length >= MAX_WEB_FINDS) break;
  }
  return out;
}

/* Progress events: compact previews of what each source found (the result built at the end replaces them). */

/** Web search is an OpenRouter server tool; other providers skip source A. */
const webSearchAvailable = (cfg: RuntimeConfig): boolean => cfg.aiProvider === 'openrouter';

/** Best-effort progress: a failed event write is logged and never fails the discovery. */
function progressEmitter(emit?: EngineEmit): (event: EngineEvent) => Promise<void> {
  return async (event) => {
    if (!emit) return;
    try {
      await emit(event);
    } catch (err) {
      console.error('[xrayads] discovery progress event failed', event.type, err);
    }
  };
}

const checkedEvidence = (a: VerifiedActivity): DiscoverPreviewEvidence => ({
  platforms: a.platforms,
  ads_found: a.ads_found,
  longest_days: a.longest_days,
  phrases: 0,
});

function adsPreview(c: Candidate, match: CompetitorMatch): DiscoverPreview {
  return {
    name: c.names[0] ?? c.domain ?? 'Advertiser',
    domain: c.domain ?? syntheticDomain(c, new Set()),
    domain_known: !!c.domain,
    match,
    found_via: ['ads'],
    activity: 'observed',
    evidence: { platforms: [...c.platforms].sort(), ads_found: c.ads.size, longest_days: c.longestDays, phrases: c.phrases.size },
  };
}

/**
 * Source A: competitors named on the web (cached 7 days when a search actually ran), then their live-ad check.
 * `ok: false` means the web call failed or couldn't be afforded — the caller notes it and skips caching.
 */
async function webStage(args: {
  cfg: RuntimeConfig;
  db: D1Database;
  aiKey: string;
  budget: SubrequestBudget;
  fresh: boolean;
  country: string;
  input: string;
  summary: BrandSummary;
  ownRegistrable: string | null;
  verify?: DiscoveryDeps['verify'];
  verifyPlatforms: Platform[];
  emit: (event: EngineEvent) => Promise<void>;
}): Promise<{ finds: WebFind[]; ok: boolean; grounded: boolean }> {
  const { cfg, db, aiKey, budget, fresh, country, input, summary, ownRegistrable, emit } = args;
  // Web search is an OpenRouter server tool; other providers skip this source rather than guess from memory.
  if (!webSearchAvailable(cfg)) return { finds: [], ok: true, grounded: true };
  const key = webKey(cfg, input, country);
  let named: NamedCompetitor[] | null = null;
  let grounded = true;
  const unavailable = async () => {
    await emit({ type: 'discover_candidates', source: 'web', competitors: [], failed: true });
    return { finds: [], ok: false, grounded: false };
  };
  if (!fresh) named = (await readCached<{ list: NamedCompetitor[] }>(db, key, WEB_TTL_MS))?.list ?? null;
  if (!named) {
    if (budget.take(AI_CALL_COST) < AI_CALL_COST) return unavailable();
    try {
      const res = await findCompetitorsOnWeb(cfg, aiKey, input, summary, country);
      named = cleanNamed(res.data.competitors, res.citations, ownRegistrable);
      grounded = res.searches > 0;
      // Only an answer grounded in a search that ran is remembered; a model-memory answer is retried next time.
      if (grounded && named.length > 0) await writeCached(db, key, { list: named });
      if (!grounded) console.warn('[xrayads] web competitor call ran no search', input);
    } catch (err) {
      console.error('[xrayads] web competitor search failed', err);
      return unavailable();
    }
  }
  const checking = !!args.verify && args.verifyPlatforms.length > 0 && named.length > 0;
  // Show the names now; each row's ad check fills in as it lands.
  await emit({
    type: 'discover_candidates',
    source: 'web',
    checking,
    competitors: named.map((n): DiscoverPreview => ({ name: n.name, domain: n.domain, domain_known: true, match: n.relation, found_via: ['web'] })),
  });
  let checks = new Map<string, VerifiedActivity>();
  let checksOk = true;
  if (args.verify && checking) {
    try {
      checks = await args.verify(
        named.map((n) => ({ name: n.name, domain: n.domain })),
        args.verifyPlatforms,
        (domain, a) => emit({ type: 'discover_checked', domain, activity: a.status, evidence: checkedEvidence(a) }),
      );
    } catch (err) {
      checksOk = false;
      console.error('[xrayads] web competitor ad check failed', err);
    }
  }
  return { finds: named.map((n) => ({ ...n, activity: checks.get(n.domain) ?? null })), ok: checksOk, grounded };
}

/* ------------------------------------------------------------------ */
/* Pipeline                                                            */
/* ------------------------------------------------------------------ */

type Plan = { brand_summary: BrandSummary; business_type: 'b2c' | 'b2b' | 'mixed'; language: string; phrases: string[] };

export async function runDiscovery(input: string, deps: DiscoveryDeps): Promise<DiscoveryOutput> {
  const { cfg, db, aiKey, scKey, budget, fresh, country, platforms } = deps;
  const notices: string[] = [];
  const now = Date.now();
  const ownDomain = normalizeDomain(input);
  /** The user's registrable domain (shop.example.co.uk → example.co.uk) — the identity candidate domains use. */
  const ownRegistrable = ownDomain ? registrableDomain(ownDomain) : null;

  /* 1. Search planner (brand summary + phrases), cached 7 days. Reserve the AI call first, then the homepage. */
  let plan: Plan | null = fresh ? null : await readCached<Plan>(db, planCacheKey(cfg, input), PLANNER_TTL_MS);
  if (!plan) {
    const granted = budget.take(AI_CALL_COST + HOMEPAGE_COST);
    const homeCap = Math.max(0, Math.min(HOMEPAGE_COST, granted - AI_CALL_COST));
    const homepage = ownDomain && homeCap > 0 ? await fetchHomepageText(ownDomain, homeCap) : null;
    if (!homepage && ownDomain) notices.push(`Could not read ${ownDomain} — phrases were inferred from the domain name only.`);
    const res = await planSearch(cfg, aiKey, input, homepage);
    plan = res.data;
    // Only remember answers grounded in the homepage (or a niche description): a failed read may be transient.
    if (homepage || !ownDomain) await writeCached(db, planCacheKey(cfg, input), plan);
  }
  const summary = plan.brand_summary;
  const phrases = [...new Set(plan.phrases.map((p) => p.trim().toLowerCase().replace(/\s+/g, ' ')).filter((p) => p.length >= 2 && p.length <= 60))].slice(0, MAX_PHRASES);

  const keywordPlatforms = platforms.filter((p) => p === 'meta' || p === 'linkedin');
  const verifyPlatforms = platforms.filter((p) => p === 'google' || p === 'linkedin' || p === 'meta');
  if (phrases.length === 0 && keywordPlatforms.length > 0) notices.push('No search phrases could be planned for this brand, so only competitors named on the web are listed.');
  const adSearch = phrases.length > 0 && keywordPlatforms.length > 0;
  const emit = progressEmitter(deps.emit);
  await emit({ type: 'discover_plan', brand_summary: summary, phrases, web_search: webSearchAvailable(cfg), ad_search: adSearch, max_results: MAX_RESULTS });

  /* A. Competitors named on the web — started now, runs while the keyword searches do. */
  const webTask = webStage({ cfg, db, aiKey, budget, fresh, country, input, summary, ownRegistrable, verify: deps.verify, verifyPlatforms, emit });

  let failures = 0;
  let skipped = 0;
  let classifyFailures = 0;
  type Pick = { match: CompetitorMatch | 'hidden'; confidence: 'high' | 'medium' | 'low'; supporting: string[] };
  const UNCLASSIFIED: Pick = { match: 'unclassified', confidence: 'low', supporting: [] };

  /* B. Advertisers seen in the category's ad searches, classified. */
  const keywordStage = async (): Promise<{ c: Candidate; pick: Pick }[]> => {
    /* 2. Keyword searches. B2B → LinkedIn gets all 4 phrases, Meta 2; otherwise Meta gets 4, LinkedIn 2. */
    const metaPhrases = platforms.includes('meta') ? (plan.business_type === 'b2b' ? phrases.slice(0, 2) : phrases) : [];
    const liPhrases = platforms.includes('linkedin') ? (plan.business_type === 'b2b' ? phrases : phrases.slice(0, 2)) : [];

    type Job = { platform: 'meta'; phrase: string; exact: boolean; sort?: 'recent' | 'impressions' } | { platform: 'linkedin'; phrase: string };
    type Obs = { platform: 'meta'; phrase: string; ads: MetaSearchAd[] } | { platform: 'linkedin'; phrase: string; ads: LinkedinSearchAd[] };
    const jobs: Job[] = [
      ...metaPhrases.map((phrase): Job => ({ platform: 'meta', phrase, exact: true })),
      ...liPhrases.map((phrase): Job => ({ platform: 'linkedin', phrase })),
    ];


    const runJob = async (job: Job): Promise<Obs | null> => {
      const mode = job.platform === 'meta' ? (job.exact ? 'exact' : job.sort === 'impressions' ? 'loose-imp' : 'loose') : 'recent';
      const key = obsKey(job.platform, job.phrase, country, mode);
      if (!fresh) {
        const cached = await readObs<{ ads: Obs['ads'] }>(db, key, cfg.cacheTtlHours * 3_600_000);
        if (cached) return { platform: job.platform, phrase: job.phrase, ads: cached.ads } as Obs;
      }
      if (budget.take(SEARCH_COST) < SEARCH_COST) {
        skipped++;
        return null;
      }
      try {
        if (job.platform === 'meta') {
          const res = await searchMetaAdLibrary(cfg, scKey, { query: job.phrase, country, exact: job.exact, sort: job.sort });
          if (!res.ok) {
            failures++;
            return null;
          }
          const ads = res.ads.slice(0, MAX_ADS_PER_SEARCH).map((a) => ({ ...a, copy: excerptOf(a.copy, 320), headline: a.headline ? excerptOf(a.headline, 200) : null }));
          await writeCached(db, key, { ads });
          return { platform: 'meta', phrase: job.phrase, ads };
        }
        const res = await searchLinkedinAdLibrary(cfg, scKey, { keyword: job.phrase, country });
        if (!res.ok) {
          failures++;
          return null;
        }
        const ads = res.ads.slice(0, MAX_ADS_PER_SEARCH).map((a) => ({ ...a, copy: excerptOf(a.copy, 320), headline: a.headline ? excerptOf(a.headline, 200) : null }));
        await writeCached(db, key, { ads });
        return { platform: 'linkedin', phrase: job.phrase, ads };
      } catch (err) {
        console.error('[xrayads] discovery search failed', job.platform, job.phrase, err);
        failures++;
        return null;
      }
    };

    // mapPool keeps input order, so aggregation is independent of which response arrives first.
    const observed = (await mapPool(jobs, SEARCH_CONCURRENCY, runJob)).filter((o): o is Obs => o !== null);
    const metaObs: { phrase: string; ads: MetaSearchAd[] }[] = observed.filter((o): o is Extract<Obs, { platform: 'meta' }> => o.platform === 'meta').map((o) => ({ phrase: o.phrase, ads: o.ads }));
    const liObs: { phrase: string; ads: LinkedinSearchAd[] }[] = observed.filter((o): o is Extract<Obs, { platform: 'linkedin' }> => o.platform === 'linkedin').map((o) => ({ phrase: o.phrase, ads: o.ads }));

    const distinctPages = (ads: MetaSearchAd[]): number => new Set(ads.map((x) => x.page_id).filter(Boolean)).size;
    /** Deterministic: most distinct advertisers first, then the planner's own priority order. */
    const strongestMetaPhrase = (): string =>
      [...metaObs].sort((a, b) => distinctPages(b.ads) - distinctPages(a.ads) || phrases.indexOf(a.phrase) - phrases.indexOf(b.phrase))[0]?.phrase ?? metaPhrases[0]!;

    // Broaden once: fewer than 5 plausible advertisers → retry the strongest phrase with relaxed matching.
    let candidates = aggregate(metaObs, liObs, ownRegistrable, now);
    if (candidates.length < 5 && metaPhrases.length > 0) {
      const extra = await runJob({ platform: 'meta', phrase: strongestMetaPhrase(), exact: false });
      if (extra && extra.platform === 'meta') metaObs.push({ phrase: extra.phrase, ads: extra.ads });
      candidates = aggregate(metaObs, liObs, ownRegistrable, now);
    }
    // Still nothing → one look at who advertises most on the strongest phrase (relaxed, by impressions).
    if (candidates.length === 0 && metaPhrases.length > 0) {
      const extra = await runJob({ platform: 'meta', phrase: strongestMetaPhrase(), exact: false, sort: 'impressions' });
      if (extra && extra.platform === 'meta') metaObs.push({ phrase: extra.phrase, ads: extra.ads });
      candidates = aggregate(metaObs, liObs, ownRegistrable, now);
    }

    if (candidates.length === 0) return [];

    /* 3. Shortlist + AI classification (ids only; the model can't add advertisers or numbers). */

    interface BriefSet {
      briefs: ClassifyCandidate[];
      /** Ad ids actually shown to the model for each candidate — the only citations it may make. */
      shown: Set<string>[];
    }
    const makeBriefs = (list: Candidate[]): BriefSet => {
      const samples = list.map((c) => samplesOf(c, 2));
      return {
        briefs: list.map((c, i) => ({
          id: `c${i + 1}`,
          name: c.names[0] ?? c.domain ?? 'Advertiser',
          domain: c.domain,
          platforms: [...c.platforms].sort(),
          phrases: [...c.phrases].sort(),
          ads_found: c.ads.size,
          creative_groups: c.groups.size,
          longest_days: c.longestDays,
          samples: samples[i]!.map((s) => ({ id: s.id, excerpt: s.excerpt.slice(0, 260), started_at: s.started_at })),
        })),
        shown: samples.map((ss) => new Set(ss.map((s) => s.id))),
      };
    };

    /** One classification call for the given briefs (or a subset of their indexes). Returns picks by list index. */
    const askPicks = async (set: BriefSet, subset?: number[]): Promise<Map<number, Pick>> => {
      const out = new Map<number, Pick>();
      const briefs = subset ? subset.map((i) => set.briefs[i]!) : set.briefs;
      if (briefs.length === 0) return out;
      if (budget.take(AI_CALL_COST) < AI_CALL_COST) {
        skipped++;
        return out;
      }
      try {
        const res = await classifyCandidates(cfg, aiKey, summary, briefs);
        for (const p of res.data.picks) {
          const m = /^c([1-9]\d*)$/.exec(p.id);
          const index = m ? Number(m[1]) - 1 : -1;
          if (index < 0 || index >= set.briefs.length) continue; // ids the model made up
          if (subset && !subset.includes(index)) continue;
          if (out.has(index)) continue; // duplicate: first one wins
          if (p.match === 'invalid') continue; // unusable classification → stays missing (repair / unclassified)
          // Citations must be ids of the excerpts this candidate was actually shown.
          const supporting = [...new Set(p.supporting_ad_ids)].filter((id) => set.shown[index]!.has(id)).slice(0, 2);
          const match: Pick['match'] = p.match === 'marketplace' || p.match === 'publisher' || p.match === 'irrelevant' ? 'hidden' : p.match;
          out.set(index, { match, confidence: p.confidence, supporting });
        }
      } catch (err) {
        classifyFailures++;
        console.error('[xrayads] discovery classification failed', err);
      }
      return out;
    };

    /** Classify a list: one call, then one repair call for ids the reply omitted. */
    const classifyList = async (list: Candidate[]): Promise<Pick[]> => {
      const set = makeBriefs(list);
      const picks = await askPicks(set);
      const missing = list.map((_, i) => i).filter((i) => !picks.has(i));
      if (picks.size > 0 && missing.length > 0 && missing.length < list.length) {
        const more = await askPicks(set, missing);
        for (const [i, p] of more) picks.set(i, p);
      }
      return list.map((_, i) => picks.get(i) ?? UNCLASSIFIED);
    };

    const identityOf = (c: Candidate): Set<string> => {
      const ids = new Set<string>();
      if (c.metaPageId) ids.add(`meta:${c.metaPageId}`);
      if (c.domain) ids.add(`dom:${c.domain}`);
      const n = squash(c.names[0] ?? '');
      if (n) ids.add(`name:${n}`);
      return ids;
    };
    const sharesIdentity = (a: Set<string>, b: Set<string>): boolean => [...a].some((k) => b.has(k));

    let top = shortlist(candidates);
    // First pass: one call. The repair (if needed) can run in parallel with the second-chance search below.
    const firstSet = makeBriefs(top);
    const firstPicks = await askPicks(firstSet);
    let missing = top.map((_, i) => i).filter((i) => !firstPicks.has(i));
    const repairNeeded = (): boolean => firstPicks.size > 0 && missing.length > 0 && missing.length < top.length;
    const directCount = (): number => [...firstPicks.values()].filter((p) => p.match === 'direct').length;

    let extra: Obs | null = null;
    if (metaPhrases.length > 0 && directCount() + missing.length < 3 && repairNeeded()) {
      // Repair alone can't reach three direct matches: run the impressions search alongside the repair.
      const [more, e] = await Promise.all([
        askPicks(firstSet, missing),
        runJob({ platform: 'meta', phrase: strongestMetaPhrase(), exact: false, sort: 'impressions' }),
      ]);
      for (const [i, p] of more) firstPicks.set(i, p);
      extra = e;
    } else if (repairNeeded()) {
      const more = await askPicks(firstSet, missing);
      for (const [i, p] of more) firstPicks.set(i, p);
    }
    let classified = top.map((_, i) => firstPicks.get(i) ?? UNCLASSIFIED);

    // Second chance: when fewer than 3 advertisers came back as direct competitors, look at who is advertising
    // most on the strongest phrase (relaxed matching, sorted by impressions — the category's incumbents) and
    // classify the newcomers. At most one extra search and one extra classification call.
    if (directCount() < 3 && metaPhrases.length > 0 && !extra) {
      extra = await runJob({ platform: 'meta', phrase: strongestMetaPhrase(), exact: false, sort: 'impressions' });
    }
    if (extra && extra.platform === 'meta') {
      metaObs.push({ phrase: extra.phrase, ads: extra.ads });
      candidates = aggregate(metaObs, liObs, ownRegistrable, now);
      // Reconcile by identity (page id / domain / name): refresh evidence for advertisers already in the
      // shortlist (keeping their classification), then classify only genuinely new advertisers — from the whole
      // ranked list, so newcomers below the shortlist cutoff still count.
      const rebuilt = shortlist(candidates);
      const topIds = top.map(identityOf);
      const usedRebuilt = new Set<number>();
      for (let ti = 0; ti < top.length; ti++) {
        const ri = rebuilt.findIndex((_, j) => !usedRebuilt.has(j) && sharesIdentity(topIds[ti]!, identityOf(rebuilt[j]!)));
        if (ri >= 0) {
          usedRebuilt.add(ri);
          top[ti] = rebuilt[ri]!;
        }
      }
      const fresh = candidates.filter((c) => {
        const ids = identityOf(c);
        return !topIds.some((t) => sharesIdentity(t, ids));
      }).slice(0, 10);
      if (fresh.length > 0) {
        const more = await classifyList(fresh);
        top = [...top, ...fresh];
        classified = [...classified, ...more];
      }
    }

    if (classified.every((p) => p.match === 'unclassified')) {
      // Classifier unavailable or returned nothing usable: every candidate stays unclassified (listed, unchecked).
      notices.push('The AI ranking was unavailable, so advertisers are listed by the evidence alone — review them before comparing.');
    }

    return top.map((c, i) => ({ c, pick: classified[i] ?? UNCLASSIFIED })).filter((f) => f.pick.match !== 'hidden');
  };
  const keywordRows = adSearch ? await keywordStage() : [];
  if (adSearch) {
    await emit({
      type: 'discover_candidates',
      source: 'ads',
      competitors: keywordRows.map(({ c, pick }) => adsPreview(c, pick.match === 'hidden' ? 'unclassified' : pick.match)),
    });
  }
  const web = await webTask;

  if (skipped > 0) notices.push("Some searches were skipped to stay within this run's request limit.");
  if (failures > 0) notices.push("Some ad-library searches couldn't be completed, so the list may be missing advertisers.");
  if (!web.ok) notices.push('The web search for competitors was unavailable this time, so only advertisers seen in the ad libraries are listed.');
  else if (!web.grounded && web.finds.length > 0) notices.push('Some competitor names came from the AI model without a live web search — check them before comparing.');
  // A run missing a search, a check or grounding is never cached: the next attempt should retry.
  const degraded = failures > 0 || skipped > 0 || classifyFailures > 0 || !web.ok || !web.grounded;

  /* Merge: a web find that is also a category advertiser becomes one row (same registrable domain or name). */
  type Row = { c: Candidate | null; pick: Pick | null; web: WebFind | null };
  const rows: Row[] = keywordRows.map((r) => ({ c: r.c, pick: r.pick, web: null }));
  for (const f of web.finds) {
    // Same company when the domains match; by name only when the advertiser has no known domain (two companies
    // called "Atlas" with different websites stay two rows).
    const same = rows.find((r) => r.c && !r.web && (r.c.domain ? r.c.domain === f.domain : squash(r.c.names[0] ?? '') !== '' && squash(r.c.names[0] ?? '') === squash(f.name)));
    if (same) same.web = f;
    else rows.push({ c: null, pick: null, web: f });
  }

  const matchOf = (r: Row): CompetitorMatch => {
    if (r.web?.relation === 'direct') return 'direct';
    if (r.pick && r.pick.match !== 'hidden') return r.pick.match;
    return r.web ? r.web.relation : 'unclassified';
  };
  // Ad-library finds are advertisers by definition; web finds carry their live-ad check.
  const activityOf = (r: Row): CompetitorActivity => (r.c ? 'observed' : (r.web?.activity?.status ?? 'unverified'));
  const adsOf = (r: Row): number => Math.max(r.c?.ads.size ?? 0, r.web?.activity?.ads_found ?? 0);
  const matchRank: Record<CompetitorMatch, number> = { direct: 0, adjacent: 2, reseller: 3, unclassified: 4 };
  const rankOf = (r: Row): number => matchRank[matchOf(r)] + (matchOf(r) === 'direct' && activityOf(r) !== 'observed' ? 1 : 0);
  const confRank = { high: 0, medium: 1, low: 2 } as const;
  rows.sort(
    (a, b) =>
      rankOf(a) - rankOf(b) ||
      Number(!a.web) - Number(!b.web) || // named on the web and seen advertising first
      confRank[a.pick?.confidence ?? 'medium'] - confRank[b.pick?.confidence ?? 'medium'] ||
      adsOf(b) - adsOf(a) ||
      (b.c?.score ?? 0) - (a.c?.score ?? 0) ||
      (a.c?.names[0] ?? a.web?.name ?? '').localeCompare(b.c?.names[0] ?? b.web?.name ?? ''),
  );

  /* Deterministic evidence + stable keys. Real domains are reserved before any synthetic key is minted. */
  const usedDomains = new Set<string>();
  for (const r of rows) {
    if (r.c?.domain) usedDomains.add(r.c.domain);
    if (r.web) usedDomains.add(r.web.domain);
  }
  const competitors: CompetitorSuggestion[] = [];
  for (const r of rows) {
    if (competitors.length >= MAX_RESULTS) break;
    const match = matchOf(r);
    const activity = activityOf(r);
    const webSource = r.web ? { why: r.web.why, sources: r.web.sources } : null;
    const checked = r.web?.activity ?? null;
    if (r.c) {
      const c = r.c;
      const domainKnown = !!c.domain || !!r.web;
      const domain = c.domain ?? r.web?.domain ?? syntheticDomain(c, usedDomains);
      usedDomains.add(domain);
      const samples = samplesOf(c, 3);
      const supporting = r.pick?.supporting ?? [];
      if (supporting.length) samples.sort((a, b) => Number(supporting.includes(b.id)) - Number(supporting.includes(a.id)));
      const platformsSeen = [...new Set<Platform>([...c.platforms, ...(checked?.platforms ?? [])])].sort();
      const longest = Math.max(c.longestDays ?? -1, checked?.longest_days ?? -1);
      const evidence: CompetitorEvidence = {
        phrases: [...c.phrases].sort(),
        ads_found: adsOf(r),
        creative_groups: c.groups.size,
        platforms: platformsSeen,
        longest_days: longest >= 0 ? longest : null,
        longest_started_at: (checked?.longest_days ?? -1) > (c.longestDays ?? -1) ? checked!.longest_started_at : c.longestStartedAt,
        domain_known: domainKnown,
        samples,
      };
      competitors.push({
        name: c.names[0] ?? r.web?.name ?? domain,
        domain,
        reason: evidenceLine(evidence.platforms, evidence.ads_found, evidence.phrases.length, evidence.longest_days),
        match,
        meta_page_id: c.metaPageId,
        evidence,
        found_via: r.web ? ['web', 'ads'] : ['ads'],
        activity,
        web: webSource,
      });
      continue;
    }
    const f = r.web!;
    usedDomains.add(f.domain);
    const evidence: CompetitorEvidence = {
      phrases: [],
      ads_found: checked?.ads_found ?? 0,
      creative_groups: checked?.ads_found ?? 0,
      platforms: checked?.platforms ?? [],
      longest_days: checked?.longest_days ?? null,
      longest_started_at: checked?.longest_started_at ?? null,
      domain_known: true,
      samples: checked?.samples ?? [],
    };
    competitors.push({
      name: f.name,
      domain: f.domain,
      reason: activityLine(activity, evidence),
      match,
      meta_page_id: null,
      evidence,
      found_via: ['web'],
      activity,
      web: webSource,
    });
  }
  if (competitors.length === 0) {
    const where = country === 'ALL' ? 'any country' : countryName(country);
    notices.push(`No competitors were found for this brand in ${where}. Try another country, or add a competitor by domain.`);
  }

  // Profiles for compare: domain → name + Meta page id (so the teardown fetches that exact page).
  // Merged with what an earlier discovery for this input + country wrote, so a platform subset never hides them.
  const ttlMs = cfg.cacheTtlHours * 3_600_000;
  const prior = (await readCached<Record<string, DiscoveredProfile>>(db, profilesKey(input, country), ttlMs)) ?? {};
  const profiles: Record<string, DiscoveredProfile> = {};
  const cutoff = Date.now() - ttlMs;
  for (const [domain, p] of Object.entries(prior)) {
    if (p && (p.at == null || p.at >= cutoff)) profiles[domain] = p; // prune entries not seen recently
  }
  for (const c of competitors) {
    const prev = prior[c.domain];
    profiles[c.domain] = {
      name: c.name,
      // A platform-subset discovery (e.g. LinkedIn only) must not erase a known Meta page id.
      meta_page_id: c.meta_page_id ?? prev?.meta_page_id ?? null,
      at: Date.now(),
    };
  }
  await writeCached(db, profilesKey(input, country), profiles);

  return { brand_summary: summary, phrases, competitors, notices, degraded };
}
