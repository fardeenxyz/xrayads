import { batch, createMemo, createRoot, createSignal } from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import type {
  AdWithAnalysis,
  AppConfig,
  BrandInfo,
  BrandProfiles,
  BrandSummary,
  CacheInfo,
  CompareResult,
  CompetitorSuggestion,
  DiscoverPreview,
  DiscoverPreviewEvidence,
  DiscoverResult,
  Gap,
  Platform,
  PlatformStatus,
  Playbook,
  RunRecord,
  TeardownResult,
  Timings,
} from '../../shared/types';
import { PLATFORMS } from '../../shared/types';
import { byLongevity, displayNameFromInput, isNewAd, normalizeDomain, slugifyBrand } from '../../shared/format';
import { apiGet, apiPost, apiPut, followRun, getConfig } from './api';
import { isBlankAd } from './creative';

/* ------------------------------------------------------------------ */
/* Global app state                                                    */
/* ------------------------------------------------------------------ */

export type Mode = 'audit' | 'find';
export type RunStatus = 'idle' | 'discovering' | 'confirming' | 'running' | 'done' | 'error';
export type Sheet = 'api' | 'saved' | null;

/** Each workflow is its own page: auditing one competitor, and finding + comparing competitors. */
export const ROUTE_PATH: Record<Mode, string> = { audit: '/app', find: '/app/competitors' };

function normalizePath(p: string): string {
  return p.replace(/\/+$/, '') || '/';
}
const currentPath = (): string => (typeof window === 'undefined' ? '/' : normalizePath(window.location.pathname));

const [config, setConfig] = createSignal<AppConfig | null>(null);
const [demo, setDemo] = createSignal(true);
/** The pathname is authoritative: the visible workflow is derived from it, never set by a run's events. */
const [route, setRoute] = createSignal(currentPath());
const mode = (): Mode => (route() === ROUTE_PATH.find ? 'find' : 'audit');
/** Each page keeps its own input: a competitor to audit vs. your own domain or niche. */
const [auditQuery, setAuditQuery] = createSignal('');
/** Exact profiles picked for the brand being audited (profile picker); cleared when the user types another brand. */
/** The brand id the picks belong to, and whether the user edited them (an edit — even clearing — is sent with the next run). */
const [auditProfiles, setAuditProfiles] = createSignal<BrandProfiles>({});
let auditProfilesFor: string | null = null;
let auditProfilesEdited = false;
const brandKeyOf = (q: string): string => slugifyBrand(q.trim());
const [findQuery, setFindQuery] = createSignal('');
const query = (): string => (mode() === 'find' ? findQuery() : auditQuery());
const setQuery = (v: string): void => {
  if (mode() === 'find') setFindQuery(v);
  else setAuditQuery(v);
};
const [platforms, setPlatforms] = createSignal<Platform[]>([...PLATFORMS]);
const [country, setCountry] = createSignal('ALL');
const [fresh, setFresh] = createSignal(false);
/** Where the audit on screen came from: a reopened saved run (0 credits) or a run that just did work. */
export interface AuditSource {
  reused: boolean;
  /** When the run on screen finished (ms). */
  finishedAt: number | null;
}
const [auditSource, setAuditSource] = createSignal<AuditSource | null>(null);
/** The request is out but the server hasn't said yet whether it's a reopen or new work: the page stays as it is. */
const [auditStarting, setAuditStarting] = createSignal(false);
const [status, setStatus] = createSignal<RunStatus>('idle');
const [errorMsg, setErrorMsg] = createSignal<string | null>(null);
const [sheet, setSheet] = createSignal<Sheet>(null);
const [initialized, setInitialized] = createSignal(false);

export const app = {
  config,
  demo,
  route,
  auditProfiles,
  setAuditProfiles,
  /** Pick the audited brand's exact profiles and remember them for its next teardown ({} clears them). */
  saveAuditProfiles(profiles: BrandProfiles) {
    setAuditProfiles({ ...profiles });
    auditProfilesEdited = true;
    const q = auditQuery().trim();
    if (!q) return;
    auditProfilesFor = brandKeyOf(q);
    if (demo()) return; // demo fixtures never touch saved profiles
    const domain = normalizeDomain(q);
    const id = brandKeyOf(q);
    void apiPut(`/api/brands/${encodeURIComponent(id)}/profiles`, { profiles, query: q, domain, name: domain ? undefined : q }).catch(() => {});
  },
  mode,
  query,
  platforms,
  country,
  fresh,
  auditSource,
  auditStarting,
  status,
  errorMsg,
  sheet,
  initialized,
  setQuery,
  navigate,
  syncFromLocation,
  setCountry,
  setFresh,
  setSheet,
  setErrorMsg,
  toggleDemo() {
    setDemo((d) => !d);
  },
  togglePlatform(p: Platform) {
    setPlatforms((list) => {
      if (list.includes(p)) {
        if (list.length === 1) return list; // keep at least one
        return list.filter((x) => x !== p);
      }
      return PLATFORMS.filter((x) => x === p || list.includes(x));
    });
  },
  async init() {
    try {
      const cfg = await getConfig();
      setConfig(cfg);
      setDemo(cfg.demo_default);
      return cfg;
    } catch {
      setErrorMsg('Could not reach the XrayAds API. Is the Worker running on this origin?');
      return null;
    }
  },
};

/* ------------------------------------------------------------------ */
/* Teardown (Mode A) state                                             */
/* ------------------------------------------------------------------ */

export interface TeardownState {
  running: boolean;
  brand: BrandInfo | null;
  mode: 'demo' | 'live' | null;
  fetchedAt: string | null;
  cache: CacheInfo | null;
  platforms: PlatformStatus[];
  ads: AdWithAnalysis[];
  playbook: Playbook | null;
  timings: Timings | null;
  totalAds: number;
  markdown: string;
  notices: string[];
  stage: string | null;
  stageMessage: string;
  error: string | null;
  fetchMs: number | null;
  analyzedCount: number;
  analysisTotal: number;
  query: string;
}

const emptyTeardown: TeardownState = {
  running: false,
  brand: null,
  mode: null,
  fetchedAt: null,
  cache: null,
  platforms: [],
  ads: [],
  playbook: null,
  timings: null,
  totalAds: 0,
  markdown: '',
  notices: [],
  stage: null,
  stageMessage: '',
  error: null,
  fetchMs: null,
  analyzedCount: 0,
  analysisTotal: 0,
  query: '',
};

export const [teardown, setTeardown] = createStore<TeardownState>({ ...emptyTeardown });

let teardownAbort: AbortController | null = null;

function auditProfilesSync(r: TeardownResult) {
  auditProfilesFor = r.brand.id;
  auditProfilesEdited = false;
}

function applyTeardownResult(r: TeardownResult) {
  batch(() => {
    // Whoever applies a result says where it came from afterwards (a Compare drill-in leaves it unset).
    setAuditSource(null);
    shownAuditInput = null;
    setTeardown({
      running: false,
      brand: r.brand,
      mode: r.mode,
      fetchedAt: r.fetched_at,
      cache: r.cache,
      platforms: r.platforms,
      ads: r.ads,
      playbook: r.playbook,
      timings: r.timings,
      totalAds: r.total_ads,
      markdown: r.markdown,
      notices: r.notices,
      stage: 'done',
      stageMessage: 'Teardown complete.',
      error: null,
      fetchMs: r.timings.fetch_ms,
      analyzedCount: r.ads.filter((a) => a.analysis).length,
      analysisTotal: r.ads.filter((a) => a.analysis || a.analysis_state === 'queued' || a.analysis_state === 'failed').length,
      query: r.brand.query,
    });
    setAuditQuery(r.brand.query);
    // The picks shown are the ones this teardown used (a competitor opened from Compare brings its own) —
    // displayed, not an edit, so the next run doesn't re-send them.
    setAuditProfiles({ ...(r.brand.profiles ?? {}) });
    auditProfilesSync(r);
    setStatus('done');
    setErrorMsg(null);
    resetFilters();
  });
}

/** Jump straight into a competitor's grid from the Compare view (no re-fetch needed). */
export function loadTeardown(r: TeardownResult) {
  teardownAbort?.abort();
  applyTeardownResult(r);
  setSheet(null);
  // A competitor's teardown from a comparison isn't a run of its own: the audit page shows it without a link.
  routeRun.audit = null;
  teardownRunId = null;
  navigate(ROUTE_PATH.audit);
}

/* ------------------------------------------------------------------ */
/* Durable runs: URL sync + cancel helpers                             */
/* ------------------------------------------------------------------ */

let teardownRunId: string | null = null;
let discoverRunId: string | null = null;
/** Input of the newest discovery requested from this tab (an identical request reuses the same server run). */
let wantedDiscoverKey = '';
let compareRunId: string | null = null;

/** The run id in ?run=<id> — a shareable link that reopens (or rejoins) a run. */
export function runIdFromUrl(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('run');
  } catch {
    return null;
  }
}

/** The run each page last showed, so switching pages restores that page's ?run= link. */
const routeRun: Record<Mode, string | null> = { audit: null, find: null };

/**
 * Remember `runId` as the run of `owner`'s page; the URL only changes when that page is the one on screen, so a
 * run finishing in the background never rewrites the other page's link.
 */
function setRunInUrl(runId: string | null, owner: Mode): void {
  routeRun[owner] = runId;
  // Only the page's own path: Brands (and the landing page) never get a ?run= link written onto them.
  if (route() !== ROUTE_PATH[owner]) return;
  try {
    const url = new URL(window.location.href);
    if (runId) url.searchParams.set('run', runId);
    else url.searchParams.delete('run');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  } catch {
    /* not in a browser */
  }
}

export function clearRunInUrl(owner: Mode = mode()): void {
  setRunInUrl(null, owner);
}

/** Bumped on every page change, so a slow run lookup never drags the user back to the page it belongs to. */
let navGen = 0;

/** Go to a page (pushes history unless `replace`); the page's last run comes back as ?run=. */
function navigate(path: string, opts?: { replace?: boolean }): void {
  navGen++;
  const target = normalizePath(path.split(/[?#]/)[0] ?? '/');
  const owner: Mode | null = target === ROUTE_PATH.find ? 'find' : target === ROUTE_PATH.audit ? 'audit' : null;
  const run = owner ? routeRun[owner] : null;
  const url = target + (run ? `?run=${encodeURIComponent(run)}` : '');
  try {
    if (opts?.replace) window.history.replaceState({}, '', url);
    else window.history.pushState({}, '', url);
  } catch {
    /* not in a browser */
  }
  setRoute(target);
  setErrorMsg(null);
  if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
}

/** Back/forward: follow the pathname, and reopen the run in ?run= when it isn't the one this page shows. */
function syncFromLocation(): void {
  navGen++;
  setRoute(currentPath());
  const runId = runIdFromUrl();
  if (runId && route() !== '/app/brands' && runId !== routeRun[mode()]) void resumeRun(runId);
}

/** Best-effort: a superseded run stops spending upstream calls. */
function cancelRunQuietly(runId: string): void {
  void apiPost(`/api/runs/${encodeURIComponent(runId)}/cancel`, {}).catch(() => {});
}

/** Shared by the live follow and by resuming a run: apply the saved result if the stream ended without one. */
async function settleTeardownFollow(runId: string): Promise<void> {
  if (!teardown.running) return;
  const final = await apiGet<RunRecord>(`/api/runs/${encodeURIComponent(runId)}`).catch(() => null);
  if (final?.status === 'done' && final.result) {
    applyTeardownResult(final.result as TeardownResult);
    return;
  }
  const message = final?.error ?? teardown.error ?? 'The run ended before the teardown finished.';
  setTeardown({ running: false, error: message });
  setStatus('error');
  setErrorMsg(message);
}

function handleTeardownEvent(event: string, data: any): void {
  switch (event) {
    case 'stage':
      setTeardown({ stage: data.stage, stageMessage: data.message });
      break;
    case 'cache':
      setTeardown('cache', { hit: Boolean(data.hit), age_seconds: data.age_seconds ?? null, ttl_hours: config()?.cache_ttl_hours ?? 24 });
      break;
    case 'platform': {
      const st = data.status as PlatformStatus;
      const idx = teardown.platforms.findIndex((p) => p.platform === st.platform);
      if (idx >= 0) setTeardown('platforms', idx, st);
      else setTeardown('platforms', (list) => [...list, st]);
      break;
    }
    case 'ads': {
      const ads = data.ads as AdWithAnalysis[];
      // Progress counts this run's breakdowns only: ads queued for analysis (older results have no states).
      const hasStates = ads.some((a) => a.analysis_state);
      const queued = hasStates ? ads.filter((a) => a.analysis_state === 'queued').length : ads.filter((a) => !a.analysis).length;
      setTeardown({ ads, analysisTotal: queued, analyzedCount: 0 });
      break;
    }
    case 'analysis_skipped': {
      const dropped = new Set<string>(Array.isArray(data.ad_ids) ? data.ad_ids : []);
      const backfilled = new Set<string>(Array.isArray(data.backfilled_ad_ids) ? data.backfilled_ad_ids : []);
      if (dropped.size === 0 && backfilled.size === 0) break;
      let cleared = 0;
      for (const id of dropped) {
        const idx = teardown.ads.findIndex((a) => a.id === id);
        // Only ads still waiting in the queue transition (replay stays idempotent).
        if (idx >= 0 && !teardown.ads[idx]!.analysis && teardown.ads[idx]!.analysis_state === 'queued') {
          setTeardown('ads', idx, (a) => ({ ...a, analysis_state: 'skipped' as const }));
          cleared++;
        }
      }
      let refilled = 0;
      for (const id of backfilled) {
        const idx = teardown.ads.findIndex((a) => a.id === id);
        if (idx >= 0 && !teardown.ads[idx]!.analysis && teardown.ads[idx]!.analysis_state === 'skipped') {
          setTeardown('ads', idx, (a) => ({ ...a, analysis_state: 'queued' as const }));
          refilled++;
        }
      }
      // Net queue change: drops leave the count, replacements join it.
      setTeardown('analysisTotal', (t) => Math.max(teardown.analyzedCount, t - cleared + refilled));
      break;
    }
    case 'analysis': {
      const idx = teardown.ads.findIndex((a) => a.id === data.ad_id);
      if (idx >= 0) {
        setTeardown('ads', idx, (a) => ({ ...a, analysis: data.analysis, analysis_latency_ms: data.latency_ms, analysis_cached: Boolean(data.cached), analysis_state: 'ready' as const }));
      }
      setTeardown('analyzedCount', (c) => c + 1);
      break;
    }
    case 'playbook':
      setTeardown('playbook', data.playbook as Playbook);
      break;
    case 'notice':
      setTeardown('notices', (list) => (list.includes(data.message) ? list : [...list, data.message]));
      break;
    case 'error':
      setTeardown({ error: data.message, running: false });
      setStatus('error');
      setErrorMsg(data.message);
      break;
    case 'done':
      applyTeardownResult(data.result as TeardownResult);
      break;
  }
}

/**
 * Audit a brand. A recent identical audit is reopened as-is by the server (0 credits, 0 AI calls), so nothing on
 * the page changes until the server answers: a reopen swaps the result in, only real work shows progress.
 * `refresh: 'ads'` refetches the ads (only new ads get analyzed); `'analysis'` also redoes breakdowns + playbook.
 */
/** The input of the audit on screen, so a refresh repeats exactly that audit (scope, country, picks, demo). */
let shownAuditInput: { input: Record<string, unknown>; demo: boolean } | null = null;

export async function runTeardown(brandQuery?: string, opts?: { refresh?: 'ads' | 'analysis'; base?: { input: Record<string, unknown>; demo: boolean } }) {
  const q = (brandQuery ?? auditQuery()).trim();
  if (!q) return;
  teardownAbort?.abort();
  const ac = new AbortController();
  teardownAbort = ac;

  batch(() => {
    setAuditQuery(q);
    setErrorMsg(null);
    setAuditStarting(true);
  });

  // The dashboard grid lists every fetched ad; a balanced sample of them gets AI breakdowns.
  let input: Record<string, unknown>;
  let runDemo = demo();
  if (opts?.base) {
    // A refresh repeats the audit on screen, not whatever the controls say now.
    const { fresh: _f, reanalyze: _r, ...rest } = opts.base.input;
    input = { ...rest };
    runDemo = opts.base.demo;
  } else {
    input = { brand_or_domain: q, platforms: platforms(), include_all_ads: true };
    // Send picks only when they were chosen for THIS brand and the user edited them (clearing sends {} explicitly,
    // so a just-cleared brand doesn't fall back to its saved picks). Otherwise the worker uses the brand's saved picks.
    const sameBrand = auditProfilesFor === brandKeyOf(q);
    if (sameBrand && auditProfilesEdited) input.profiles = auditProfiles();
    if (country() !== 'ALL') input.country = country();
  }
  const sentInput = { ...input };
  if (opts?.refresh) input.fresh = true;
  if (opts?.refresh === 'analysis') input.reanalyze = true;

  const showProgress = () =>
    batch(() => {
      setStatus('running');
      resetFilters();
      setSelectedAdId(null);
      setAuditSource(null);
      setTeardown({
        ...emptyTeardown,
        running: true,
        stage: 'cache_check',
        stageMessage: 'Starting teardown…',
        query: q,
      });
    });

  try {
    // Durable run: the Workflow executes it, this tab only follows the events stream (and can rejoin later).
    const run = await apiPost<RunRecord>('/api/runs', { kind: 'teardown', input, demo: runDemo });
    // A newer run (or a restored link) took over while this one was being created: change nothing. The run is not
    // cancelled — an identical request from another tab may be following it.
    if (ac.signal.aborted) return;
    setAuditStarting(false);
    const shown = { input: sentInput, demo: runDemo };
    const previous = teardownRunId;
    teardownRunId = run.id;
    setRunInUrl(run.id, 'audit');
    if (previous && previous !== run.id) cancelRunQuietly(previous);

    if (run.status === 'done' && run.result) {
      batch(() => {
        setSelectedAdId(null);
        applyTeardownResult(run.result as TeardownResult);
        setAuditSource({ reused: Boolean(run.reused), finishedAt: run.finished_at });
        shownAuditInput = shown;
      });
      return;
    }
    if (run.status === 'error') throw new Error(run.error ?? 'The teardown failed.');

    showProgress();
    await followRun(run.id, (e, d) => !ac.signal.aborted && handleTeardownEvent(e, d), ac.signal);
    if (ac.signal.aborted) return;
    await settleTeardownFollow(run.id);
    if (!ac.signal.aborted && !teardown.running && !teardown.error) {
      setAuditSource({ reused: false, finishedAt: Date.now() });
      shownAuditInput = shown;
    }
  } catch (err) {
    // A superseded request never writes its late failure over the audit that replaced it.
    if ((err as Error)?.name === 'AbortError' || ac.signal.aborted) return;
    const message = err instanceof Error ? err.message : String(err);
    setTeardown({ running: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  } finally {
    if (teardownAbort === ac) setAuditStarting(false);
  }
}

/** Refetch the audit on screen: new ads only get analyzed, or (`analysis`) redo every breakdown and the playbook. */
export function refreshTeardown(kind: 'ads' | 'analysis'): Promise<void> {
  // The audit on screen, exactly as it was requested (a reopened spelling variant or a picked scope included).
  const base = shownAuditInput ?? undefined;
  const q = base ? String(base.input.brand_or_domain ?? '') : teardown.query || auditQuery();
  return runTeardown(q, { refresh: kind, base });
}

async function resumeTeardownRun(run: RunRecord): Promise<boolean> {
  const q = String((run.input as { brand_or_domain?: string }).brand_or_domain ?? '');
  setAuditProfiles({ ...((run.input as { profiles?: BrandProfiles }).profiles ?? {}) });
  auditProfilesFor = slugifyBrand(q);
  auditProfilesEdited = false;
  // Whatever this page was following stops first, so its late events can't overwrite the restored run.
  teardownAbort?.abort();
  teardownRunId = run.id;
  setAuditStarting(false);
  const shown = { input: { ...(run.input as Record<string, unknown>) }, demo: run.demo };

  if (run.status === 'done' && run.result) {
    batch(() => {
      applyTeardownResult(run.result as TeardownResult);
      setAuditSource({ reused: true, finishedAt: run.finished_at });
      shownAuditInput = shown;
    });
    return true;
  }
  if (run.status === 'error' || run.status === 'cancelled') {
    const message = run.error ?? 'The teardown failed.';
    batch(() => {
      setAuditQuery(q);
        setStatus('error');
      setErrorMsg(message);
      setTeardown({ ...emptyTeardown, running: false, error: message, query: q });
    });
    return true;
  }

  // Queued / running: attach to the events stream — it replays everything so far, then follows live.
  teardownAbort?.abort();
  const ac = new AbortController();
  teardownAbort = ac;
  batch(() => {
    setAuditQuery(q);
    setStatus('running');
    setErrorMsg(null);
    resetFilters();
    setSelectedAdId(null);
    setAuditSource(null);
    setTeardown({ ...emptyTeardown, running: true, stage: 'cache_check', stageMessage: 'Rejoining the run…', query: q });
  });
  try {
    await followRun(run.id, (e, d) => !ac.signal.aborted && handleTeardownEvent(e, d), ac.signal);
    if (ac.signal.aborted) return true;
    await settleTeardownFollow(run.id);
    if (!ac.signal.aborted && !teardown.running && !teardown.error) {
      setAuditSource({ reused: false, finishedAt: Date.now() });
      shownAuditInput = shown;
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return true;
    const message = err instanceof Error ? err.message : String(err);
    setTeardown({ running: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Client-side filters & sort (instant, zero network)                  */
/* ------------------------------------------------------------------ */

export type FormatFilter = 'all' | 'video' | 'image' | 'carousel' | 'text';
export const FORMAT_FILTERS: { key: FormatFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'video', label: 'Video' },
  { key: 'image', label: 'Image' },
  { key: 'carousel', label: 'Carousel' },
  { key: 'text', label: 'Text' },
];
export type StatusFilter = 'active' | 'stopped' | 'all';
export type SortKey = 'longest' | 'newest' | 'platform';

const [formatFilter, setFormatFilter] = createSignal<FormatFilter>('all');
const [minDays, setMinDays] = createSignal(0);
const [statusFilter, setStatusFilter] = createSignal<StatusFilter>('active');
const [search, setSearch] = createSignal('');
const [sort, setSort] = createSignal<SortKey>('longest');
const [selectedAdId, setSelectedAdId] = createSignal<string | null>(null);
/** Ads with no preview and no text are folded into one line under the grid until the user asks to see them. */
const [showBlank, setShowBlank] = createSignal(false);
/** Only ads launched within the last 14 days (fresh creative). */
const [onlyNew, setOnlyNew] = createSignal(false);

/** Path of the index search page (every saved ad, across brands). */
export const SEARCH_PATH = '/app/search';
/** An ad shown outside a teardown (search results): the drawer opens it with its own brand and mode. */
export interface BrowseAd {
  ad: AdWithAnalysis;
  brand: string;
  demo: boolean;
  /** The brand row it came from: the same ad id can be saved under two brands (search spans every brand). */
  brandId?: string;
}
const [browseAds, setBrowseAdsSignal] = createSignal<BrowseAd[]>([]);
const [browseFocus, setBrowseFocus] = createSignal<string | null>(null);
/** The search page registers the ads it shows, so clicking one opens the shared drawer. */
export function setBrowseAds(list: BrowseAd[]): void {
  setBrowseAdsSignal(list);
}
/** Remember which brand's copy of an ad was clicked, so the drawer opens that one (call before selecting the ad). */
export function focusBrowseAd(brandId: string | null): void {
  setBrowseFocus(brandId);
}
/**
 * The search result (or Brands page "What's new" ad) behind an ad id, while that page is on screen. Never while a
 * swipe-file ad is open: that shows its own saved snapshot, brand and mode.
 */
export function browseAd(id: string | null): BrowseAd | null {
  if (!id || selectedSaved() || (route() !== SEARCH_PATH && route() !== '/app/brands')) return null;
  const list = browseAds();
  const focus = browseFocus();
  return (focus ? list.find((b) => b.ad.id === id && b.brandId === focus) : undefined) ?? list.find((b) => b.ad.id === id) ?? null;
}

export const filters = {
  formatFilter,
  setFormatFilter,
  minDays,
  setMinDays,
  statusFilter,
  setStatusFilter,
  search,
  setSearch,
  sort,
  setSort,
  selectedAdId,
  setSelectedAdId: selectAdId,
  showBlank,
  setShowBlank,
  onlyNew,
  setOnlyNew,
};

/** The audit input changed: picks that belonged to the previous brand no longer apply. */
export function auditQueryChanged(v: string) {
  if (auditProfilesFor && auditProfilesFor !== brandKeyOf(v)) {
    setAuditProfiles({});
    auditProfilesFor = null;
    auditProfilesEdited = false;
  }
  setAuditQuery(v);
}

export function resetFilters() {
  batch(() => {
    setFormatFilter('all');
    setMinDays(0);
    setStatusFilter('active');
    setSearch('');
    setSort('longest');
    setShowBlank(false);
    setOnlyNew(false);
  });
}

/** "Clear filters" also re-enables every platform pill (the pills are both filter and fetch scope). */
export function clearAllFilters() {
  batch(() => {
    setPlatforms([...PLATFORMS]);
    resetFilters();
  });
}

export function hasActiveFilters(): boolean {
  return platforms().length < PLATFORMS.length || formatFilter() !== 'all' || minDays() > 0 || statusFilter() !== 'active' || onlyNew() || search().trim() !== '';
}

const filtering = createRoot(() => {
  type Facet = 'platform' | 'format' | 'status';
  /** Every filter except `skip` — the basis for that filter's own counts (faceted search). */
  const matches = (a: AdWithAnalysis, skip?: Facet | 'blank' | 'new'): boolean => {
    if (skip !== 'blank' && !showBlank() && teardown.mode !== 'demo' && isBlankAd(a)) return false;
    if (skip !== 'new' && onlyNew() && !isNewAd(a)) return false;
    if (skip !== 'platform' && !platforms().includes(a.platform)) return false;
    const ff = formatFilter();
    if (skip !== 'format' && ff !== 'all' && a.media_type !== ff) return false;
    const md = minDays();
    if (md > 0 && (a.days_running ?? 0) < md) return false;
    const sf = statusFilter();
    if (skip !== 'status' && sf !== 'all' && a.status !== sf) return false;
    const q = search().trim().toLowerCase();
    if (q && !`${a.copy} ${a.headline ?? ''} ${a.analysis?.hook ?? ''} ${a.analysis?.angle ?? ''} ${a.analysis?.offer ?? ''} ${a.format_detail ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  };

  const filteredAds = createMemo<AdWithAnalysis[]>(() => {
    const list = teardown.ads.filter((a) => matches(a));
    const s = sort();
    if (s === 'longest') list.sort(byLongevity);
    else if (s === 'newest') list.sort((a, b) => Date.parse(b.started_at ?? '') - Date.parse(a.started_at ?? '') || byLongevity(a, b));
    else list.sort((a, b) => a.platform.localeCompare(b.platform) || byLongevity(a, b));
    return list;
  });

  const selectedAd = createMemo<AdWithAnalysis | null>(() => {
    const id = selectedAdId();
    if (!id) return null;
    // Opened from the swipe file: its saved snapshot. Otherwise the live grid's ad (falling back to a snapshot).
    if (selectedSaved()) return savedAd(id)?.ad ?? null;
    const browsed = browseAd(id);
    if (browsed) return browsed.ad;
    return teardown.ads.find((a) => a.id === id) ?? savedAd(id)?.ad ?? null;
  });

  /** Ads per platform under every other filter — what the platform pills show. */
  const platformCounts = createMemo(() => {
    const out: Partial<Record<Platform, number>> = {};
    for (const a of teardown.ads) if (matches(a, 'platform')) out[a.platform] = (out[a.platform] ?? 0) + 1;
    return out;
  });
  /** Ads per format under every other filter — what the format tabs show. */
  const formatCounts = createMemo(() => {
    const out: Partial<Record<FormatFilter, number>> = { all: 0 };
    for (const a of teardown.ads) {
      if (!matches(a, 'format')) continue;
      out.all = (out.all ?? 0) + 1;
      const key = a.media_type as FormatFilter;
      if (key !== 'all' && FORMAT_FILTERS.some((f) => f.key === key)) out[key] = (out[key] ?? 0) + 1;
    }
    return out;
  });
  /** Unfiltered totals (the run summary sentence) — the toggle counts below follow the other filters. */
  const activeTotal = createMemo(() => teardown.ads.filter((a) => a.status === 'active').length);
  const stoppedTotal = createMemo(() => teardown.ads.filter((a) => a.status === 'stopped').length);
  /** Active ads launched in the last 14 days, under the other filters — the "New" chip's count. */
  const newCount = createMemo(() => teardown.ads.filter((a) => isNewAd(a) && matches(a, 'new')).length);
  /** Ads hidden for having no preview and no text (under the other filters). */
  const blankCount = createMemo(() => (teardown.mode === 'demo' ? 0 : teardown.ads.filter((a) => isBlankAd(a) && matches(a, 'blank')).length));
  const activeCount = createMemo(() => teardown.ads.filter((a) => a.status === 'active' && matches(a, 'status')).length);
  const stoppedCount = createMemo(() => teardown.ads.filter((a) => a.status === 'stopped' && matches(a, 'status')).length);

  return { filteredAds, selectedAd, activeCount, stoppedCount, activeTotal, stoppedTotal, platformCounts, formatCounts, blankCount, newCount };
});

export const filteredAds = filtering.filteredAds;
export const selectedAd = filtering.selectedAd;

/* ------------------------------------------------------------------ */
/* Saved ads (swipe file): kept in this browser, no account needed     */
/* ------------------------------------------------------------------ */

export interface SavedAd {
  /** The ad's id (`platform:externalId`). */
  id: string;
  saved_at: string;
  /** Which brand's teardown it was saved from (for the drawer's title and Markdown). */
  brand: string;
  /** Saved from a demo fixture: renders demo artwork, never mixed with live ads. */
  demo: boolean;
  /** A snapshot of the ad at save time, breakdown included, so it still opens after the run expires. */
  ad: AdWithAnalysis;
}

const SAVED_KEY = 'xrayads.saved.v1';
const SAVED_MAX = 200;

/** Only well-formed records survive: the store is user-editable JSON and every field is read as text. */
function validSaved(v: unknown): v is SavedAd {
  if (!v || typeof v !== 'object') return false;
  const s = v as Partial<SavedAd>;
  const ad = s.ad as Partial<AdWithAnalysis> | undefined;
  if (typeof s.id !== 'string' || !s.id || typeof s.brand !== 'string' || !s.saved_at || typeof s.saved_at !== 'string') return false;
  if (!ad || typeof ad !== 'object' || typeof ad.id !== 'string' || ad.id !== s.id) return false;
  if (!PLATFORMS.includes(ad.platform as Platform)) return false;
  const text = (x: unknown) => x == null || typeof x === 'string';
  if (!text(ad.copy) || !text(ad.headline) || !text(ad.cta) || !text(ad.landing_url) || !text(ad.thumbnail_url) || !text(ad.media_url) || !text(ad.transcript) || !text(ad.ad_library_url) || !text(ad.format_detail) || !text(ad.started_at) || !text(ad.advertiser)) return false;
  if (typeof ad.media_type !== 'string' || typeof ad.status !== 'string') return false;
  if (ad.analysis != null && (typeof ad.analysis !== 'object' || typeof ad.analysis.hook !== 'string')) return false;
  return true;
}

function loadSaved(): SavedAd[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as unknown[]).filter(validSaved).slice(0, SAVED_MAX) : [];
  } catch {
    return [];
  }
}

const [savedAds, setSavedAds] = createSignal<SavedAd[]>(loadSaved());
/** True when the browser refused to persist the list (private mode, storage full): it lives for this visit only. */
const [savedPersistFailed, setSavedPersistFailed] = createSignal(false);

function persistSaved(list: SavedAd[]): void {
  setSavedAds(list);
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    setSavedPersistFailed(false);
  } catch {
    setSavedPersistFailed(true);
  }
}

export const saved = savedAds;
export const savedPersistError = savedPersistFailed;
export const isAdSaved = (id: string): boolean => savedAds().some((s) => s.id === id);

/** Save an ad to the swipe file (a trimmed snapshot: long copy and transcripts are capped). */
export function saveAd(ad: AdWithAnalysis, brand: string, demo = false): void {
  if (isAdSaved(ad.id)) return;
  const snapshot: AdWithAnalysis = {
    ...ad,
    copy: (ad.copy ?? '').slice(0, 2500),
    transcript: ad.transcript ? ad.transcript.slice(0, 8000) : null,
  };
  persistSaved([{ id: ad.id, saved_at: new Date().toISOString(), brand, demo, ad: snapshot }, ...savedAds()].slice(0, SAVED_MAX));
}

export function unsaveAd(id: string): void {
  persistSaved(savedAds().filter((s) => s.id !== id));
}

/** The saved entry for an ad id, if it's in the swipe file. */
export function savedAd(id: string | null): SavedAd | null {
  return id ? (savedAds().find((s) => s.id === id) ?? null) : null;
}

/** The brand an ad belongs to: the saved ad's own brand first (it may be from an earlier teardown), else the live one. */
export function savedBrandOf(id: string | null): string | null {
  if (!id) return null;
  // The search/Brands card that was clicked names its own brand (a saved copy may come from another brand).
  const browsed = browseAd(id);
  if (browsed) return browsed.brand;
  const s = savedAd(id);
  if (s) return s.brand;
  return teardown.ads.some((a) => a.id === id) ? (teardown.brand?.display_name ?? null) : null;
}

/** Opening a saved ad shows its snapshot (not a newer live version of the same ad id). */
const [selectedSaved, setSelectedSaved] = createSignal(false);
export function openSavedAd(id: string): void {
  setSelectedSaved(true);
  setSelectedAdId(id);
}
/** Selecting from the grid or closing: back to live ads. */
export function selectAdId(id: string | null): void {
  setSelectedSaved(false);
  setSelectedAdId(id);
}
export const activeCount = filtering.activeCount;
export const stoppedCount = filtering.stoppedCount;
export const activeTotal = filtering.activeTotal;
export const stoppedTotal = filtering.stoppedTotal;
export const platformCounts = filtering.platformCounts;
export const formatCounts = filtering.formatCounts;
export const blankCount = filtering.blankCount;
export const newCount = filtering.newCount;

/**
 * The brand's name as its ads spell it ("MailerLite", not "Mailerlite" from the domain): the most common
 * advertiser name that is the same word ignoring case and punctuation.
 */
export function brandName(): string {
  const base = teardown.brand?.display_name ?? 'This brand';
  const key = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const counts = new Map<string, number>();
  for (const a of teardown.ads) {
    const n = a.advertiser?.trim();
    if (n && key(n) === key(base)) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [n, c] of counts) if (!best || c > (counts.get(best) ?? 0)) best = n;
  return best ?? base;
}

/* ------------------------------------------------------------------ */
/* Find competitors + Compare (Mode B) state                           */
/* ------------------------------------------------------------------ */

export interface CompetitorProgress {
  domain: string;
  name: string;
  status: 'queued' | 'running' | 'done' | 'error';
  ads?: number;
  ms?: number;
  message?: string;
}

export interface FindState {
  discovering: boolean;
  discover: DiscoverResult | null;
  /** Every candidate shown in the review list: AI suggestions plus ones the user added. */
  selected: CompetitorSuggestion[];
  /** Domains the user unchecked. Kept separate so unchecking is reversible (the row stays, dimmed). */
  excluded: string[];
  running: boolean;
  progress: CompetitorProgress[];
  gaps: Gap[];
  result: CompareResult | null;
  error: string | null;
  notices: string[];
  stageMessage: string;
}

export const [find, setFind] = createStore<FindState>({
  discovering: false,
  discover: null,
  selected: [],
  excluded: [],
  running: false,
  progress: [],
  gaps: [],
  result: null,
  error: null,
  notices: [],
  stageMessage: '',
});

/** The most competitors one comparison takes (discovery suggests 3–5). */
export const MAX_COMPETITORS = 5;

/** Candidates the user kept checked — the ones a comparison will run on. */
export const includedCompetitors = (): CompetitorSuggestion[] => find.selected.filter((c) => !find.excluded.includes(c.domain));

export function setCompetitorIncluded(domain: string, include: boolean) {
  if (include) {
    if (includedCompetitors().length >= MAX_COMPETITORS) return;
    setFind('excluded', (list) => list.filter((d) => d !== domain));
  } else if (!find.excluded.includes(domain)) {
    setFind('excluded', (list) => [...list, domain]);
  }
}

let compareAbort: AbortController | null = null;

function applyDiscoverResult(res: DiscoverResult): void {
  // Pre-check up to 5 direct competitors seen advertising; adjacent / reseller / unclassified ones and direct
  // competitors with no ads found stay listed but unchecked.
  const pre = new Set(
    res.competitors
      .filter((c) => c.match === 'direct' && (!c.activity || c.activity === 'observed'))
      .slice(0, MAX_COMPETITORS)
      .map((c) => c.domain),
  );
  batch(() => {
    setFind({
      discovering: false,
      discover: res,
      // A restored discovery must not sit under an earlier comparison (which renders first).
      result: null,
      gaps: [],
      running: false,
      selected: res.competitors,
      excluded: res.competitors.filter((c) => !pre.has(c.domain)).map((c) => c.domain),
      progress: res.competitors.map((c) => ({ domain: c.domain, name: c.name, status: 'queued' as const })),
      notices: res.notices,
      error: null,
    });
    setStatus('confirming');
  });
}

/* Discovery progress: what a discover run has found so far. Shown while `find.discovering`; the run's `done`
   result replaces it (it stays the source of truth — previews carry no samples and no final ranking). */

export interface DiscoverLive {
  /** From `discover_plan`: null until the site has been read. */
  summary: BrandSummary | null;
  phrases: string[];
  /** Sources this run uses. */
  webSearch: boolean;
  adSearch: boolean;
  web: 'pending' | 'done' | 'failed';
  ads: 'pending' | 'done';
  /** Competitors the web search named, whether their ad checks follow, and the domains checked so far. */
  webCount: number;
  checking: boolean;
  checked: string[];
  rows: DiscoverPreview[];
  /** Rows the final list keeps (previews can hold more candidates than that). */
  maxResults: number;
}

const idleDiscoverLive = (): DiscoverLive => ({
  summary: null,
  phrases: [],
  webSearch: true,
  adSearch: true,
  web: 'pending',
  ads: 'pending',
  webCount: 0,
  checking: false,
  checked: [],
  rows: [],
  maxResults: 15,
});

export const [discoverLive, setDiscoverLive] = createStore<DiscoverLive>(idleDiscoverLive());

const squashName = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]/g, '');

function mergePreviewEvidence(a?: DiscoverPreviewEvidence, b?: DiscoverPreviewEvidence): DiscoverPreviewEvidence | undefined {
  if (!a || !b) return a ?? b;
  const longest = Math.max(a.longest_days ?? -1, b.longest_days ?? -1);
  return {
    platforms: [...new Set([...a.platforms, ...b.platforms])].sort(),
    ads_found: Math.max(a.ads_found, b.ads_found),
    longest_days: longest >= 0 ? longest : null,
    phrases: Math.max(a.phrases, b.phrases),
  };
}

/** One company: same domain, or — for an advertiser with no website link — the same name (as the server merges). */
function samePreview(a: DiscoverPreview, b: DiscoverPreview): boolean {
  if (a.domain === b.domain) return true;
  if (a.domain_known && b.domain_known) return false;
  const n = squashName(a.name);
  return n !== '' && n === squashName(b.name);
}

const sharesSource = (a: DiscoverPreview, b: DiscoverPreview): boolean => a.found_via.some((s) => b.found_via.includes(s));

/**
 * Add streamed rows, folding a web find and an ad-library advertiser for the same company into one row. Merges are
 * cross-source and one-to-one, as on the server: two ad-library pages both called "Atlas" stay two rows.
 */
function mergePreviews(rows: readonly DiscoverPreview[], incoming: readonly DiscoverPreview[]): DiscoverPreview[] {
  const out = [...rows];
  for (const p of incoming) {
    if (out.some((r) => r.domain === p.domain && sharesSource(r, p))) continue; // already listed from this source
    const i = out.findIndex((r) => !sharesSource(r, p) && samePreview(r, p));
    if (i < 0) {
      out.push(p);
      continue;
    }
    const r = out[i]!;
    const web = r.found_via.includes('web') ? r : p.found_via.includes('web') ? p : null;
    const ads = r.found_via.includes('ads') ? r : p.found_via.includes('ads') ? p : null;
    out[i] = {
      name: ads?.name ?? r.name,
      domain: ads?.domain_known ? ads.domain : (web?.domain ?? r.domain),
      domain_known: !!(ads?.domain_known || web),
      // A web "direct" wins; otherwise the classifier's call (mirrors the final ranking).
      match: web?.match === 'direct' ? 'direct' : (ads?.match ?? r.match),
      found_via: (['web', 'ads'] as const).filter((s) => r.found_via.includes(s) || p.found_via.includes(s)),
      activity: ads ? 'observed' : (p.activity ?? r.activity),
      evidence: mergePreviewEvidence(r.evidence, p.evidence),
    };
  }
  return out;
}

function handleDiscoverEvent(event: string, data: any, onError: (message: string) => void): void {
  switch (event) {
    case 'discover_plan':
      // First event of an attempt (a retried run starts over): reset everything shown so far.
      setDiscoverLive({
        ...idleDiscoverLive(),
        summary: (data.brand_summary as BrandSummary) ?? null,
        phrases: Array.isArray(data.phrases) ? data.phrases : [],
        webSearch: data.web_search !== false,
        adSearch: data.ad_search !== false,
        web: data.web_search === false ? 'done' : 'pending',
        ads: data.ad_search === false ? 'done' : 'pending',
        maxResults: typeof data.max_results === 'number' && data.max_results > 0 ? data.max_results : 15,
      });
      break;
    case 'discover_candidates': {
      const incoming = Array.isArray(data.competitors) ? (data.competitors as DiscoverPreview[]) : [];
      batch(() => {
        if (data.source === 'web') {
          setDiscoverLive({ web: data.failed ? 'failed' : 'done', webCount: incoming.length, checking: data.checking === true });
        } else {
          setDiscoverLive('ads', 'done');
        }
        setDiscoverLive('rows', reconcile(mergePreviews(discoverLive.rows, incoming), { key: 'domain' }));
      });
      break;
    }
    case 'discover_checked': {
      const domain = String(data.domain ?? '');
      batch(() => {
        const i = discoverLive.rows.findIndex((r) => r.domain === domain);
        if (i >= 0) {
          const r = discoverLive.rows[i]!;
          setDiscoverLive('rows', i, {
            activity: r.found_via.includes('ads') ? 'observed' : data.activity,
            evidence: mergePreviewEvidence(r.evidence, data.evidence as DiscoverPreviewEvidence | undefined),
          });
        }
        if (!discoverLive.checked.includes(domain)) setDiscoverLive('checked', (c) => [...c, domain]);
      });
      break;
    }
    case 'done':
      applyDiscoverResult(data.result as DiscoverResult);
      break;
    case 'error':
      onError(data.message ?? 'Discovery failed.');
      break;
  }
}

export async function runDiscover(domainOrNiche?: string) {
  const q = (domainOrNiche ?? findQuery()).trim();
  if (!q) return;
  compareAbort?.abort();
  const ac = new AbortController();
  compareAbort = ac;
  batch(() => {
    setFindQuery(q);
    setStatus('discovering');
    setErrorMsg(null);
    setDiscoverLive(idleDiscoverLive());
    setFind({ discovering: true, discover: null, selected: [], excluded: [], running: false, progress: [], gaps: [], result: null, error: null, notices: [], stageMessage: 'Reading your site and finding competitors…' });
  });
  try {
    const input: Record<string, unknown> = { domain_or_niche: q, platforms: platforms() };
    if (country() !== 'ALL') input.country = country();
    if (fresh()) input.fresh = true;
    setFresh(false); // one-shot: the next search serves saved results again
    const runKey = JSON.stringify({ input, demo: demo() });
    wantedDiscoverKey = runKey;
    const run = await apiPost<RunRecord>('/api/runs', { kind: 'discover', input, demo: demo() });
    if (ac.signal.aborted) {
      // Superseded before the run id came back. An identical newer request is served by this same run (the
      // server dedupes), so only cancel it when nobody is waiting for it any more.
      if (!(find.discovering && wantedDiscoverKey === runKey)) cancelRunQuietly(run.id);
      return;
    }
    const previous = discoverRunId;
    discoverRunId = run.id;
    setRunInUrl(run.id, 'find');
    if (previous && previous !== run.id) cancelRunQuietly(previous);

    if (run.status === 'done' && run.result) {
      applyDiscoverResult(run.result as DiscoverResult);
      return;
    }
    if (run.status === 'error') throw new Error(run.error ?? 'Discovery failed.');

    let failed: string | null = null;
    await followRun(run.id, (event, data) => !ac.signal.aborted && handleDiscoverEvent(event, data, (m) => (failed = m)), ac.signal);
    if (ac.signal.aborted) return;
    if (find.discovering) {
      const final = await apiGet<RunRecord>(`/api/runs/${encodeURIComponent(run.id)}`).catch(() => null);
      if (ac.signal.aborted) return; // a newer discovery started meanwhile: don't overwrite it
      if (final?.status === 'done' && final.result) {
        applyDiscoverResult(final.result as DiscoverResult);
        return;
      }
      throw new Error(failed ?? final?.error ?? 'Discovery ended before it finished.');
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || ac.signal.aborted) return;
    const message = err instanceof Error ? err.message : String(err);
    setFind({ discovering: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  }
}

async function resumeDiscoverRun(run: RunRecord): Promise<boolean> {
  const q = String((run.input as { domain_or_niche?: string }).domain_or_niche ?? '');
  compareAbort?.abort();
  discoverRunId = run.id;
  wantedDiscoverKey = '';
  batch(() => {
    setFindQuery(q);
    setErrorMsg(null);
  });
  if (run.status === 'done' && run.result) {
    applyDiscoverResult(run.result as DiscoverResult);
    return true;
  }
  if (run.status === 'error' || run.status === 'cancelled') {
    const message = run.error ?? 'Discovery failed.';
    setFind({ discovering: false, discover: null, error: message });
    setStatus('error');
    setErrorMsg(message);
    return true;
  }
  compareAbort?.abort();
  const ac = new AbortController();
  compareAbort = ac;
  batch(() => {
    setDiscoverLive(idleDiscoverLive());
    setFind({ discovering: true, discover: null, selected: [], excluded: [], running: false, progress: [], gaps: [], result: null, error: null, notices: [], stageMessage: 'Reading your site and finding competitors…' });
    setStatus('discovering');
  });
  try {
    let failed: string | null = null;
    await followRun(run.id, (event, data) => !ac.signal.aborted && handleDiscoverEvent(event, data, (m) => (failed = m)), ac.signal);
    if (ac.signal.aborted) return true;
    if (find.discovering) {
      const final = await apiGet<RunRecord>(`/api/runs/${encodeURIComponent(run.id)}`).catch(() => null);
      if (ac.signal.aborted) return true; // a newer discovery started meanwhile: don't overwrite it
      if (final?.status === 'done' && final.result) {
        applyDiscoverResult(final.result as DiscoverResult);
        return true;
      }
      const message = failed ?? final?.error ?? 'Discovery ended before it finished.';
      setFind({ discovering: false, error: message });
      setStatus('error');
      setErrorMsg(message);
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || ac.signal.aborted) return true;
    const message = err instanceof Error ? err.message : String(err);
    setFind({ discovering: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  }
  return true;
}

/** Pin a listed competitor to exact profiles (or clear them with an empty object). */
export function setCompetitorProfiles(domain: string, profiles: BrandProfiles) {
  const idx = find.selected.findIndex((c) => c.domain === domain);
  if (idx < 0) return;
  // reconcile replaces the object: a platform switched back to Automatic must disappear, not be merged back in.
  // Cleared picks are an explicit {} (not null): the compare sends them so the worker clears the saved picks too.
  setFind('selected', idx, 'profiles', reconcile({ ...profiles }));
}

function hashKey(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function removeCompetitor(domain: string) {
  setFind('selected', (list) => list.filter((c) => c.domain !== domain));
  setFind('excluded', (list) => list.filter((d) => d !== domain));
  setFind('progress', (list) => list.filter((p) => p.domain !== domain));
}

export function addCompetitor(input: string, pick?: { name: string; domain: string | null; profiles: BrandProfiles }) {
  const raw = input.trim();
  if (!raw) return;
  // A picked brand without a website keys on its name (the compare looks it up by name or by its profiles).
  // Names that don't slugify (non-Latin) get a hash so two of them never share a key.
  const nameKey = slugifyBrand(raw) === 'brand' ? `brand-${hashKey(raw)}` : slugifyBrand(raw);
  const domain = pick?.domain ?? normalizeDomain(raw) ?? (pick ? nameKey : `${nameKey}.com`);
  const profiles = pick && Object.keys(pick.profiles).length > 0 ? pick.profiles : null;
  if (find.selected.some((c) => c.domain === domain)) {
    if (profiles) setCompetitorProfiles(domain, profiles);
    setCompetitorIncluded(domain, true); // re-adding an unchecked one just re-checks it
    return;
  }
  const suggestion: CompetitorSuggestion = {
    name: pick?.name ? pick.name : displayNameFromInput(raw),
    domain,
    reason: 'Added by you',
    ...(profiles ? { profiles } : {}),
  };
  setFind('selected', (list) => [...list, suggestion]);
  // Added beyond the cap → listed but unchecked, so the user chooses what to swap out.
  if (includedCompetitors().length > MAX_COMPETITORS) setFind('excluded', (list) => [...list, domain]);
  setFind('progress', (list) => [...list, { domain, name: suggestion.name, status: 'queued' }]);
}

function applyCompareResult(result: CompareResult): void {
  batch(() => {
    setFind({ result, running: false, gaps: result.gaps, notices: result.notices, error: null, stageMessage: 'Gap analysis complete.' });
    setStatus('done');
  });
}

function patchProgress(domain: string, name: string | undefined, patch: Partial<CompetitorProgress>): void {
  const idx = find.progress.findIndex((p) => p.domain === domain);
  if (idx >= 0) setFind('progress', idx, (p) => ({ ...p, ...(name ? { name } : {}), ...patch }));
  else setFind('progress', (list) => [...list, { domain, name: name ?? domain, status: 'queued' as const, ...patch }]);
}

function handleCompareEvent(event: string, data: any): void {
  switch (event) {
    case 'discover': {
      const res = data.result as DiscoverResult;
      // Keep the user's edited competitor list; only refresh the brand summary.
      setFind('discover', (d) => (d ? { ...d, brand_summary: res.brand_summary } : { ...res, competitors: find.selected }));
      break;
    }
    case 'competitor_start':
      patchProgress(data.domain, data.name, { status: 'running' });
      break;
    case 'competitor_done': {
      const t = data.teardown as TeardownResult;
      patchProgress(data.domain, undefined, { status: 'done', ads: t.total_ads, ms: t.timings?.total_ms });
      break;
    }
    case 'competitor_error':
      patchProgress(data.domain, undefined, { status: 'error', message: data.message });
      break;
    case 'gaps':
      setFind('gaps', data.gaps as Gap[]);
      setFind('stageMessage', 'Writing the opportunity report…');
      break;
    case 'stage':
      if (data.stage === 'synthesizing') setFind('stageMessage', data.message);
      break;
    case 'notice':
      setFind('notices', (list) => (list.includes(data.message) ? list : [...list, data.message]));
      break;
    case 'error':
      setFind({ error: data.message, running: false });
      setStatus('error');
      setErrorMsg(data.message);
      break;
    case 'done':
      applyCompareResult(data.result as CompareResult);
      break;
  }
}

async function settleCompareFollow(runId: string): Promise<void> {
  if (!find.running) return;
  const final = await apiGet<RunRecord>(`/api/runs/${encodeURIComponent(runId)}`).catch(() => null);
  if (final?.status === 'done' && final.result) {
    applyCompareResult(final.result as CompareResult);
    return;
  }
  const message = final?.error ?? find.error ?? 'The run ended before the gap analysis finished.';
  setFind({ running: false, error: message });
  setStatus('error');
  setErrorMsg(message);
}

/** Rebuild the step-2 discovery shape from a finished compare result (so "Edit competitors" still works). */
function discoverFromCompare(result: CompareResult): DiscoverResult {
  return {
    mode: result.mode,
    my_domain: result.my_domain,
    brand_summary: result.brand_summary,
    competitors: result.competitors.map((c) => ({ name: c.brand.display_name, domain: c.brand.domain ?? '', reason: '' })),
    timings: { total_ms: result.timings.total_ms, model: result.timings.model },
    notices: [],
  };
}

export async function runCompare() {
  const myDomain = (find.discover?.my_domain ?? findQuery()).trim();
  const competitors = includedCompetitors();
  if (!myDomain || competitors.length === 0) return;
  compareAbort?.abort();
  const ac = new AbortController();
  compareAbort = ac;

  batch(() => {
    setFind({
      running: true,
      result: null,
      gaps: [],
      error: null,
      stageMessage: 'Tearing down competitors in parallel…',
      progress: competitors.map((c) => ({ domain: c.domain, name: c.name, status: 'queued' as const })),
    });
    setStatus('running');
    setErrorMsg(null);
  });

  const input: Record<string, unknown> = {
    my_domain: myDomain,
    competitors: competitors.map((c) => c.domain),
    platforms: platforms(),
  };
  // Competitors pinned to exact profiles (or explicitly cleared, {}): keyed exactly as listed in `competitors`.
  const pinned = Object.fromEntries(competitors.filter((c) => c.profiles !== undefined && c.profiles !== null).map((c) => [c.domain, c.profiles!]));
  if (Object.keys(pinned).length > 0) input.competitor_profiles = pinned;
  if (fresh()) input.fresh = true;
  setFresh(false); // one-shot: the next compare serves saved results again
  if (country() !== 'ALL') input.country = country();
  // Exact identities (name + Meta page id) come from the discovery run the candidates were picked from.
  if (discoverRunId) input.discovery_run_id = discoverRunId;

  try {
    const run = await apiPost<RunRecord>('/api/runs', { kind: 'compare', input, demo: demo() });
    if (ac.signal.aborted) {
      cancelRunQuietly(run.id);
      return;
    }
    const previous = compareRunId;
    compareRunId = run.id;
    setRunInUrl(run.id, 'find');
    if (previous && previous !== run.id) cancelRunQuietly(previous);

    if (run.status === 'done' && run.result) {
      applyCompareResult(run.result as CompareResult);
      return;
    }
    if (run.status === 'error') throw new Error(run.error ?? 'The gap analysis failed.');

    await followRun(run.id, (e, d) => !ac.signal.aborted && handleCompareEvent(e, d), ac.signal);
    if (ac.signal.aborted) return;
    await settleCompareFollow(run.id);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    const message = err instanceof Error ? err.message : String(err);
    setFind({ running: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  }
}

async function resumeCompareRun(run: RunRecord): Promise<boolean> {
  const input = run.input as { my_domain?: string; competitors?: string[]; competitor_profiles?: Record<string, BrandProfiles> };
  const myDomain = input.my_domain ?? '';
  const domains = input.competitors ?? [];
  const pinned = input.competitor_profiles ?? {};
  const baseFind = () => ({
    discovering: false,
    discover: null,
    selected: domains.map((d) => ({ name: d, domain: d, reason: '', ...(pinned[d] ? { profiles: pinned[d] } : {}) })),
    excluded: [] as string[],
    running: false,
    progress: domains.map((d) => ({ domain: d, name: d, status: 'queued' as const })),
    gaps: [] as Gap[],
    result: null as CompareResult | null,
    error: null as string | null,
    notices: [] as string[],
    stageMessage: '',
  });
  compareAbort?.abort();
  compareRunId = run.id;

  if (run.status === 'done' && run.result) {
    const result = run.result as CompareResult;
    batch(() => {
      setFindQuery(myDomain);
        setErrorMsg(null);
      setFind({
        ...baseFind(),
        discover: discoverFromCompare(result),
        selected: result.competitors.map((c) => {
          // Each competitor's teardown carries the profiles it was fetched with — no positional matching.
          const key = c.brand.domain ?? c.brand.id;
          const profiles = c.brand.profiles ?? pinned[key] ?? null;
          return { name: c.brand.display_name, domain: key, reason: '', ...(profiles ? { profiles } : {}) };
        }),
        progress: result.competitors.map((c) => ({ domain: c.brand.domain ?? '', name: c.brand.display_name, status: 'done' as const, ads: c.teardown.total_ads })),
      });
      applyCompareResult(result);
    });
    return true;
  }
  if (run.status === 'error' || run.status === 'cancelled') {
    const message = run.error ?? 'The gap analysis failed.';
    batch(() => {
      setFindQuery(myDomain);
        setFind({ ...baseFind(), error: message });
      setStatus('error');
      setErrorMsg(message);
    });
    return true;
  }

  // Queued / running: attach to the events stream (it replays `discover`, competitor events, … then follows).
  compareAbort?.abort();
  const ac = new AbortController();
  compareAbort = ac;
  batch(() => {
    setFindQuery(myDomain);
    setErrorMsg(null);
    setFind({ ...baseFind(), running: true, stageMessage: 'Rejoining the run…' });
    setStatus('running');
  });
  try {
    await followRun(run.id, (e, d) => !ac.signal.aborted && handleCompareEvent(e, d), ac.signal);
    if (ac.signal.aborted) return true;
    await settleCompareFollow(run.id);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return true;
    const message = err instanceof Error ? err.message : String(err);
    setFind({ running: false, error: message });
    setStatus('error');
    setErrorMsg(message);
  }
  return true;
}

/** Reopen a run from its ?run=<id> link: show the saved result, or rejoin it if it's still going. */
export async function resumeRun(runId: string): Promise<boolean> {
  // Brands isn't a workflow page: a stray ?run= there is ignored rather than pulling the user away.
  if (route() === '/app/brands') return true;
  const gen = navGen;
  let run: RunRecord;
  try {
    run = await apiGet<RunRecord>(`/api/runs/${encodeURIComponent(runId)}`);
  } catch {
    return false;
  }
  // The user moved on while this loaded: don't pull them back (and don't treat the link as broken).
  if (gen !== navGen) return true;
  // A run reopens on its own page (an old /app?run=<discovery> link moves to /app/competitors).
  const owner: Mode = run.kind === 'teardown' ? 'audit' : 'find';
  routeRun[owner] = run.id;
  if (mode() !== owner) navigate(ROUTE_PATH[owner], { replace: true });
  else setRunInUrl(run.id, owner);
  if (run.kind === 'teardown') return resumeTeardownRun(run);
  if (run.kind === 'compare') return resumeCompareRun(run);
  return resumeDiscoverRun(run);
}

export function resetFind() {
  compareAbort?.abort();
  clearRunInUrl('find');
  batch(() => {
    setFind({ discovering: false, discover: null, selected: [], excluded: [], running: false, progress: [], gaps: [], result: null, error: null, notices: [], stageMessage: '' });
    setStatus('idle');
    setErrorMsg(null);
  });
}

/* ------------------------------------------------------------------ */
/* Misc helpers                                                        */
/* ------------------------------------------------------------------ */

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
