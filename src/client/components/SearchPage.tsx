import { For, Show, createEffect, createSignal, on, onCleanup, onMount, type JSX } from 'solid-js';
import type { IndexSearchHit, IndexSearchResult, IndexSearchSort, IndexStats, Platform } from '../../shared/types';
import { PLATFORMS } from '../../shared/types';
import { apiGet } from '../lib/api';
import { PLATFORM_SHORT } from '../lib/creative';
import { FORMAT_FILTERS, ROUTE_PATH, SEARCH_PATH, app, clearRunInUrl, focusBrowseAd, runTeardown, setBrowseAds, type FormatFilter } from '../lib/store';
import { cn } from '../lib/utils';
import { AdCard, SkeletonCard } from './AdCard';
import { ArrowRight, PlatformIcon, SearchIcon, XIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Skeleton } from './ui/skeleton';
import { TextField, TextFieldInput } from './ui/text-field';
import { Toggle } from './ui/toggle';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

const PAGE_SIZE = 24;
/** The API's largest offset (searchAdsInputSchema): paging stops there. */
const MAX_OFFSET = 5000;
const DEBOUNCE_MS = 250;
const EXAMPLES = ['free shipping', 'guarantee', 'founder', 'free trial', 'bundle'];
const SORT_LABELS: Record<IndexSearchSort, string> = { relevance: 'Best match', longest: 'Longest running', newest: 'Newest' };

// Page state lives at module level, so leaving the page (to open a brand's audit) and coming back keeps the search.
const [input, setInput] = createSignal('');
const [query, setQuery] = createSignal('');
const [platform, setPlatform] = createSignal<Platform | 'all'>('all');
const [format, setFormat] = createSignal<FormatFilter>('all');
const [activeOnly, setActiveOnly] = createSignal(false);
const [sort, setSort] = createSignal<IndexSearchSort | null>(null);

/** Reopen a brand on the Audit page — the same path as the Brands page (saved profiles come along). */
function openBrandAudit(q: string): void {
  clearRunInUrl('audit');
  app.navigate(ROUTE_PATH.audit);
  void runTeardown(q);
}

/** The search box text in the URL (?q=), so a search can be shared or reloaded. */
function syncUrl(q: string): void {
  if (app.route() !== SEARCH_PATH) return;
  try {
    const url = new URL(window.location.href);
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  } catch {
    /* not in a browser */
  }
}

/** 1 → 2 → 4 columns at the design breakpoints (sm 640, xl 1280) — the audit grid's masonry. */
function useColumnCount(): () => number {
  const [count, setCount] = createSignal(1);
  onMount(() => {
    const sm = window.matchMedia('(min-width: 640px)');
    const xl = window.matchMedia('(min-width: 1280px)');
    const update = () => setCount(xl.matches ? 4 : sm.matches ? 2 : 1);
    update();
    sm.addEventListener('change', update);
    xl.addEventListener('change', update);
    onCleanup(() => {
      sm.removeEventListener('change', update);
      xl.removeEventListener('change', update);
    });
  });
  return count;
}

/**
 * Search: every ad any audit has saved, across brands and platforms, searchable by copy, headline, hook, offer,
 * CTA, landing page and transcript. Reads saved results only, so a search costs 0 credits.
 */
export function SearchPage(): JSX.Element {
  const [result, setResult] = createSignal<IndexSearchResult | null>(null);
  const [hits, setHits] = createSignal<IndexSearchHit[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [stats, setStats] = createSignal<IndexStats | null>(null);
  const columnCount = useColumnCount();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gen = 0;
  let inputEl: HTMLInputElement | undefined;

  onMount(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('q');
    if (fromUrl !== null && fromUrl !== query()) {
      setInput(fromUrl);
      setQuery(fromUrl.trim());
    } else {
      syncUrl(query());
    }
    // Desktop only: focusing on a phone would throw the keyboard over the page.
    if (window.matchMedia('(min-width: 640px)').matches) inputEl?.focus();
  });
  onCleanup(() => {
    // Leaving mid-debounce: keep what was typed and search it next time, so the box and results agree.
    if (timer !== undefined && input().trim() !== query()) setQuery(input().trim());
    clearTimeout(timer);
    setBrowseAds([]);
  });

  const params = (offset: number): string => {
    const p = new URLSearchParams();
    if (query()) p.set('q', query());
    if (platform() !== 'all') p.set('platform', platform());
    if (format() !== 'all') p.set('format', format());
    if (activeOnly()) p.set('active', '1');
    if (sort()) p.set('sort', sort()!);
    p.set('limit', String(PAGE_SIZE));
    if (offset) p.set('offset', String(offset));
    p.set('demo', app.demo() ? '1' : '0');
    return p.toString();
  };

  // Any change to the query, filters or Demo Mode starts a fresh first page; a slower earlier response is ignored.
  createEffect(
    on([query, platform, format, activeOnly, sort, app.demo, app.config], () => {
      if (!app.config()) return;
      const mine = ++gen;
      setLoading(true);
      setError(null);
      apiGet<IndexSearchResult>(`/api/search?${params(0)}`)
        .then((r) => {
          if (mine !== gen) return;
          setResult(r);
          setHits(r.results);
        })
        .catch((err: unknown) => {
          if (mine !== gen) return;
          setError(err instanceof Error ? err.message : 'Search is unavailable right now.');
          setHits([]);
          setResult(null);
        })
        .finally(() => {
          if (mine === gen) setLoading(false);
        });
    }),
  );

  // Config loads before Demo Mode is set from it, so two requests can be in flight: only the newest one counts.
  let statsGen = 0;
  createEffect(
    on([app.demo, app.config], () => {
      if (!app.config()) return;
      const mine = ++statsGen;
      apiGet<IndexStats>(`/api/index/stats?demo=${app.demo() ? '1' : '0'}`)
        .then((s) => mine === statsGen && setStats(s))
        .catch(() => mine === statsGen && setStats(null));
    }),
  );

  // The drawer opens these ads by id (with their own brand and demo state) while this page is on screen.
  createEffect(() => {
    const demo = result()?.mode === 'demo';
    setBrowseAds(hits().map((h) => ({ ad: h.ad, brand: h.brand.name, demo, brandId: h.brand.id })));
  });

  const canLoadMore = () => {
    const r = result();
    return !!r && hits().length < r.total && hits().length <= MAX_OFFSET;
  };
  const loadMore = () => {
    // Never while a new first page is loading: the offset belongs to the results on screen, not the new query.
    if (!canLoadMore() || loading() || loadingMore()) return;
    const mine = gen;
    setLoadingMore(true);
    apiGet<IndexSearchResult>(`/api/search?${params(hits().length)}`)
      .then((next) => {
        if (mine !== gen) return;
        const seen = new Set(hits().map((h) => `${h.brand.id}|${h.ad.id}`));
        setHits([...hits(), ...next.results.filter((h) => !seen.has(`${h.brand.id}|${h.ad.id}`))]);
        setResult({ ...next, results: [] });
      })
      .catch((err: unknown) => {
        if (mine === gen) setError(err instanceof Error ? err.message : 'Could not load more results.');
      })
      .finally(() => setLoadingMore(false));
  };

  const changeInput = (v: string) => {
    setInput(v);
    clearTimeout(timer);
    timer = setTimeout(() => {
      setQuery(v.trim());
      syncUrl(v.trim());
    }, DEBOUNCE_MS);
  };
  const submitNow = (v: string) => {
    clearTimeout(timer);
    setInput(v);
    setQuery(v.trim());
    syncUrl(v.trim());
  };

  // Search results never "analyze": a background audit must not turn their cards into "Analyzing…".
  const cards = () => hits().map((h) => ({ ...h, ad: { ...h.ad, analysis_state: h.ad.analysis ? ('ready' as const) : ('skipped' as const) } }));
  const columns = () => {
    const n = columnCount();
    const cols: ReturnType<typeof cards>[] = Array.from({ length: n }, () => []);
    cards().forEach((h, i) => cols[i % n]!.push(h));
    return cols;
  };
  const browsing = () => !query();
  const sortValue = (): IndexSearchSort => sort() ?? (browsing() ? 'longest' : 'relevance');
  const sortOptions = (): IndexSearchSort[] => (browsing() ? ['longest', 'newest'] : ['relevance', 'longest', 'newest']);
  const hasFilters = () => platform() !== 'all' || format() !== 'all' || activeOnly();

  return (
    <section class="mt-8 xr-fade-up" data-name="Search page">
      <h1 class="text-h1 font-bold">Search every saved ad</h1>
      <p class="mt-1.5 max-w-[680px] text-body text-ink-quiet">
        Hooks, offers, CTAs, landing pages and transcripts from every brand audited so far. Searching reads saved results only, so it never costs a credit.
      </p>

      <form
        class="mt-5"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submitNow(input());
        }}
      >
        {/* The TextField root is the box (README TextField pattern); the primary search is 46px with a 1.5px ink border. */}
        <TextField
          value={input()}
          onChange={changeInput}
          class="flex h-11.5 w-full flex-row items-center gap-2.5 rounded-md border-[1.5px] border-ink bg-surface px-4 focus-within:ring-3 focus-within:ring-accent/20"
        >
          <SearchIcon size={17} class="flex-none text-accent" />
          <TextFieldInput
            ref={inputEl}
            type="search"
            placeholder='Search copy, hooks and offers — e.g. free shipping, "money back", founder'
            // Override: borderless input inside the boxed root — TextFieldInput has no bare variant.
            class="h-auto rounded-none border-0 bg-transparent p-0 font-medium outline-none placeholder:font-normal focus-visible:ring-0 [&::-webkit-search-cancel-button]:hidden"
            aria-label="Search saved ads"
            spellcheck={false}
            autocomplete="off"
          />
          <Show when={input().length > 0}>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => submitNow('')} class="flex-none" aria-label="Clear search">
              <XIcon />
            </Button>
          </Show>
        </TextField>
      </form>

      <div class="mt-3.5 flex flex-wrap items-center gap-2.5" aria-label="Filter results">
        {/* Override: on narrow screens the tracks scroll sideways instead of widening the page. */}
        <ToggleGroup variant="segmented" size="sm" value={platform()} onChange={(v) => v && setPlatform(v as Platform | 'all')} class="max-w-full overflow-x-auto" aria-label="Platform">
          <ToggleGroupItem value="all">All platforms</ToggleGroupItem>
          <For each={PLATFORMS}>
            {(p) => (
              <ToggleGroupItem value={p} aria-label={PLATFORM_SHORT[p]}>
                <PlatformIcon platform={p} size={13} />
                {PLATFORM_SHORT[p]}
              </ToggleGroupItem>
            )}
          </For>
        </ToggleGroup>

        <ToggleGroup variant="segmented" size="sm" value={format()} onChange={(v) => v && setFormat(v as FormatFilter)} class="max-w-full overflow-x-auto" aria-label="Format">
          <For each={FORMAT_FILTERS}>{(f) => <ToggleGroupItem value={f.key}>{f.key === 'all' ? 'All formats' : f.label}</ToggleGroupItem>}</For>
        </ToggleGroup>

        <Toggle variant="chip" pressed={activeOnly()} onChange={setActiveOnly} class="h-9">
          <span class={cn('block size-1.5 rounded-full', activeOnly() ? 'bg-signal' : 'bg-ink-faint')} aria-hidden="true" />
          Still running
        </Toggle>

        <Select<IndexSearchSort>
          options={sortOptions()}
          value={sortValue()}
          onChange={(v) => v && setSort(v)}
          itemComponent={(p) => <SelectItem item={p.item}>{SORT_LABELS[p.item.rawValue]}</SelectItem>}
        >
          <SelectTrigger size="sm" aria-label="Sort results">
            Sort:
            <SelectValue class="font-semibold">{SORT_LABELS[sortValue()]}</SelectValue>
          </SelectTrigger>
          <SelectContent />
        </Select>

        <Show when={hasFilters()}>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => {
              setPlatform('all');
              setFormat('all');
              setActiveOnly(false);
            }}
          >
            Clear filters
          </Button>
        </Show>

        <Show when={result()}>
          {(r) => (
            <span class="ml-auto text-small text-ink-quiet" aria-live="polite">
              <b class="font-mono font-semibold text-ink">{r().total}</b> {r().total === 1 ? 'ad' : 'ads'}
              {browsing() ? '' : ' match'}
            </span>
          )}
        </Show>
      </div>

      <Show when={result()?.mode === 'demo'}>
        <p class="mt-3 text-small text-ink-quiet">Demo data — sample brands and ads for preview. Turn Demo Mode off to search ads saved from live audits.</p>
      </Show>

      <Show when={error()}>
        <Alert variant="destructive" class="mt-4">
          <AlertDescription>{error()}</AlertDescription>
        </Alert>
      </Show>

      <Show when={browsing()}>
        <IndexOverview stats={stats()} onExample={submitNow} />
      </Show>

      <Show when={!browsing() && result()?.match === 'any' && hits().length > 0}>
        <p class="mt-4 text-small text-ink-quiet">No ad has every word, so these match some of them.</p>
      </Show>

      <Show when={browsing() && hits().length > 0}>
        <h2 class="mt-8 text-h2 font-bold">Longest-running ads across every brand</h2>
        <p class="mt-1 text-small text-ink-quiet">Ads that keep running are the ones that work — longevity is the signal.</p>
      </Show>

      <Show
        when={hits().length > 0}
        fallback={
          <Show
            when={loading()}
            fallback={
              <Show when={result() && !error()}>
                <NoResults query={query()} filtered={hasFilters()} onClear={() => submitNow('')} />
              </Show>
            }
          >
            <section class="mt-5 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading results">
              <For each={Array.from({ length: columnCount() }, (_, i) => i)}>{(i) => <SkeletonCard tall={i % 2 === 1} />}</For>
            </section>
          </Show>
        }
      >
        <section
          class={cn('mt-5 grid grid-cols-1 items-start gap-5 transition-opacity duration-150 ease-snap sm:grid-cols-2 xl:grid-cols-4', loading() && 'opacity-60')}
          aria-label="Search results"
          aria-busy={loading()}
        >
          <For each={columns()}>
            {(col) => (
              <div class="min-w-0">
                <For each={col}>
                  {(h) => (
                    <div
                      class="min-w-0"
                      data-name={`Search result · ${h.brand.id}`}
                      // A capture listener runs before the card's own click, so the drawer opens this brand's copy of the ad.
                      ref={(el) => el.addEventListener('click', () => focusBrowseAd(h.brand.id), { capture: true })}
                    >
                      <BrandLine brand={h.brand} />
                      <AdCard ad={h.ad} brandName={h.brand.name} demo={result()?.mode === 'demo'} />
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
        </section>
        <Show when={canLoadMore()}>
          <div class="mt-1 flex justify-center">
            <Button type="button" variant="outline" size="sm" onClick={loadMore} disabled={loading() || loadingMore()}>
              {loadingMore() ? 'Loading…' : `Show more · ${result()!.total - hits().length} left`}
            </Button>
          </div>
        </Show>
      </Show>
    </section>
  );
}

/** Which brand an ad belongs to; clicking reopens that brand's audit. */
function BrandLine(props: { brand: IndexSearchHit['brand'] }): JSX.Element {
  return (
    <button
      type="button"
      class="group/brand mb-2 flex w-full min-w-0 items-center gap-2 rounded-md text-left text-small text-ink-quiet transition-colors duration-150 ease-snap hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/25"
      onClick={() => openBrandAudit(props.brand.query)}
      title={`Open the ${props.brand.name} audit`}
    >
      <SiteIcon domain={props.brand.domain ?? ''} name={props.brand.name} size={20} class="flex-none" />
      <span class="min-w-0 truncate font-semibold text-ink">{props.brand.name}</span>
      {/* The domain gives way first (shrink-6), so the brand name stays readable in narrow columns. */}
      <Show when={props.brand.domain && props.brand.domain !== props.brand.name.toLowerCase()}>
        <span class="hidden min-w-0 shrink-6 truncate font-mono text-micro text-ink-faint sm:inline">{props.brand.domain}</span>
      </Show>
      <span class="ml-auto flex flex-none items-center gap-1 text-accent opacity-0 transition-opacity duration-150 ease-snap group-hover/brand:opacity-100 group-focus-visible/brand:opacity-100">
        Audit <ArrowRight size={12} />
      </span>
    </button>
  );
}

/** Empty search: what the saved index holds and a few one-click searches. */
function IndexOverview(props: { stats: IndexStats | null; onExample: (q: string) => void }): JSX.Element {
  const platformsWithAds = () => PLATFORMS.filter((p) => (props.stats?.platforms[p] ?? 0) > 0);
  return (
    <Card class="mt-6" data-name="Index overview">
      <CardContent class="px-6 py-6 sm:px-8">
        <Show
          when={props.stats}
          fallback={
            <div aria-label="Loading">
              <Skeleton class="h-6 w-2/3" />
              <Skeleton class="mt-3 h-4 w-1/2" />
            </div>
          }
        >
          {(s) => (
            <>
              <p class="text-h3 font-semibold text-ink">
                <b class="font-mono">{s().ads.toLocaleString('en-US')}</b> ads · <b class="font-mono">{s().brands}</b> {s().brands === 1 ? 'brand' : 'brands'} ·{' '}
                <b class="font-mono">{platformsWithAds().length}</b> {platformsWithAds().length === 1 ? 'platform' : 'platforms'} · <b class="font-mono">0</b> credits per search
              </p>
              <Show when={platformsWithAds().length > 0}>
                <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-ink-quiet">
                  <For each={platformsWithAds()}>
                    {(p) => (
                      <span class="flex items-center gap-1.5">
                        <PlatformIcon platform={p} size={13} />
                        {PLATFORM_SHORT[p]}
                        <span class="font-mono text-micro text-ink">{(s().platforms[p] ?? 0).toLocaleString('en-US')}</span>
                      </span>
                    )}
                  </For>
                  <Show when={s().analyzed > 0}>
                    <span>
                      · <span class="font-mono text-micro text-ink">{s().analyzed.toLocaleString('en-US')}</span> with an AI breakdown
                    </span>
                  </Show>
                </div>
              </Show>
            </>
          )}
        </Show>
        <div class="mt-5 flex flex-wrap items-center gap-2">
          <span class="mr-1 text-small font-semibold text-ink-quiet">Try</span>
          <For each={EXAMPLES}>
            {(q) => (
              <Button type="button" variant="outline" size="sm" onClick={() => props.onExample(q)}>
                <SearchIcon size={12} class="text-ink-faint" />
                {q}
              </Button>
            )}
          </For>
        </div>
      </CardContent>
    </Card>
  );
}

function NoResults(props: { query: string; filtered: boolean; onClear: () => void }): JSX.Element {
  return (
    <Card class="mt-6">
      <CardContent class="px-8 py-12 text-center">
        <div class="mx-auto mb-3 flex size-11 items-center justify-center rounded-md bg-sunken text-ink-quiet">
          <SearchIcon size={18} />
        </div>
        <h3 class="text-h3 font-semibold">{props.query ? `No saved ads match “${props.query}”` : 'No saved ads yet'}</h3>
        <p class="mx-auto mt-1.5 max-w-[460px] text-body text-ink-quiet">
          {props.query
            ? props.filtered
              ? 'Try fewer words or clear the filters. Only ads from brands someone has audited are searchable.'
              : 'Try fewer or different words. Only ads from brands someone has audited are searchable — audit a brand to add its ads.'
            : 'Audit a competitor and its ads become searchable here.'}
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2.5">
          <Show when={props.query}>
            <Button type="button" variant="outline" size="sm" onClick={props.onClear}>
              Clear search
            </Button>
            <Show when={props.query.length >= 2 && props.query.length <= 60}>
              <Button type="button" variant="dark" size="sm" onClick={() => openBrandAudit(props.query)}>
                Audit “{props.query}” <ArrowRight />
              </Button>
            </Show>
          </Show>
          <Show when={!props.query}>
            <Button type="button" variant="dark" size="sm" onClick={() => app.navigate(ROUTE_PATH.audit)}>
              New audit <ArrowRight />
            </Button>
          </Show>
        </div>
      </CardContent>
    </Card>
  );
}
