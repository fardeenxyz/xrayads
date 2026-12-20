import { For, Show, createEffect, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import type { AdWithAnalysis, Platform, PlatformStatus } from '../shared/types';
import { PLATFORMS } from '../shared/types';
import { PLATFORM_LABEL, PLATFORM_SHORT } from './lib/creative';
import { hookText, NEW_AD_DAYS } from '../shared/format';
import {
  FORMAT_FILTERS,
  activeCount,
  blankCount,
  newCount,
  brandName,
  saved,
  auditQueryChanged,
  activeTotal,
  app,
  copyText,
  filteredAds,
  filters,
  hasActiveFilters,
  clearAllFilters,
  ROUTE_PATH,
  SEARCH_PATH,
  clearRunInUrl,
  find,
  resumeRun,
  runDiscover,
  runIdFromUrl,
  runTeardown,
  refreshTeardown,
  formatCounts,
  platformCounts,
  stoppedCount,
  stoppedTotal,
  teardown,
  type FormatFilter,
  type SortKey,
} from './lib/store';
import { AdCard, SkeletonCard } from './components/AdCard';
import { AdDrawer } from './components/AdDrawer';
import { PlaybookStrip } from './components/PlaybookStrip';
import { FindCompetitors } from './components/FindCompetitors';
import { BrandsPage } from './components/BrandsPage';
import { SearchPage } from './components/SearchPage';
import { ProfilePicker } from './components/ProfilePicker';
import { Landing } from './components/Landing';
import { Sheets } from './components/ApiSheet';
import { SiteIcon } from './components/SiteIcon';
import { apiGet } from './lib/api';
import {
  ArrowRight,
  Bolt,
  BookmarkIcon,
  CopyIcon,
  RefreshIcon,
  GithubIcon,
  GridIcon,
  Logo,
  PlatformIcon,
  SearchIcon,
  XIcon,
} from './components/Icons';
import { cn } from './lib/utils';
import { Alert, AlertDescription } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button, buttonVariants } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { Progress } from './components/ui/progress';
import { CountryPicker } from './components/CountryPicker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select';
import { Switch, SwitchControl, SwitchLabel, SwitchThumb } from './components/ui/switch';
import { TextField, TextFieldInput } from './components/ui/text-field';
import { Toggle } from './components/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from './components/ui/tooltip';

const REPO_URL = 'https://github.com/fardeenxyz/xrayads';

const SORT_LABELS: Record<string, string> = {
  longest: 'Longest running',
  newest: 'Newest',
  platform: 'Platform',
};

export default function App(): JSX.Element {
  onMount(() => {
    const onPop = () => app.syncFromLocation();
    window.addEventListener('popstate', onPop);
    onCleanup(() => window.removeEventListener('popstate', onPop));
    void app.init();
  });

  const inDashboard = () => app.route() === ROUTE_PATH.audit || app.route() === ROUTE_PATH.find || app.route() === '/app/brands' || app.route() === SEARCH_PATH;
  return (
    <>
      <Show when={inDashboard()} fallback={<Landing onOpen={() => app.navigate(ROUTE_PATH.audit)} />}>
        <Dashboard onHome={() => app.navigate('/')} />
      </Show>
      <Sheets />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard shell                                                     */
/* ------------------------------------------------------------------ */

function Dashboard(props: { onHome: () => void }): JSX.Element {
  // Boot once config has loaded: reopen the run in ?run=<id> (a shareable link — its saved result, or rejoin it
  // live if it's still going). Nothing else starts on its own.
  let booted = false;
  createEffect(() => {
    if (!app.config() || booted) return;
    booted = true;
    const runId = runIdFromUrl();
    if (runId) {
      void resumeRun(runId).then((ok) => {
        if (!ok) clearRunInUrl();
      });
    }
    // Nothing runs on its own: a teardown only starts when the user asks for one.
  });

  return (
    <div class="flex min-h-screen flex-col">
      <TopBar onHome={props.onHome} />
      <main class="mx-auto flex w-full max-w-[1360px] flex-1 flex-col px-5 pb-2 sm:px-10">
        <div class="flex-1">
        <Show when={app.route() !== '/app/brands' && app.route() !== SEARCH_PATH}>
          <CommandBar />
        </Show>
        <Show when={!app.demo() && app.config()?.config_error}>
          {(msg) => (
            <Alert variant="destructive" class="mt-4">
              <AlertDescription>Live mode isn't set up yet: {msg()} Demo Mode still works.</AlertDescription>
            </Alert>
          )}
        </Show>
        <Show when={app.errorMsg()}>
          <Alert variant="destructive" class="mt-4">
            <AlertDescription>{app.errorMsg()}</AlertDescription>
            <Button type="button" variant="link" size="xs" onClick={() => app.setErrorMsg(null)}>
              Dismiss
            </Button>
          </Alert>
        </Show>
        <Show when={app.route() !== SEARCH_PATH} fallback={<SearchPage />}>
        <Show when={app.route() === '/app/brands'} fallback={
          <Show when={app.mode() === 'find'} fallback={<TeardownView />}>
            <FindCompetitors />
          </Show>
        }>
          <BrandsPage />
        </Show>
        </Show>
        </div>
        <Footer />
      </main>
      <AdDrawer />
    </div>
  );
}

/**
 * A page link in the top bar: a real <a href> (middle-click opens a new tab), routed in place on a plain click.
 * Pages are navigation, so they live here — the command bar only holds the current page's input.
 */
function RouteLink(props: { mode?: 'audit' | 'find'; path?: string; label: string; short?: string; title: string; class?: string; icon?: JSX.Element }): JSX.Element {
  const path = () => props.path ?? ROUTE_PATH[props.mode ?? 'audit'];
  const active = () => app.route() === path();
  return (
    <a
      href={path()}
      class={cn(buttonVariants({ variant: active() ? 'secondary' : 'ghost', size: 'xs' }), 'whitespace-nowrap', props.class)}
      aria-current={active() ? 'page' : undefined}
      aria-label={props.icon ? props.label : undefined}
      title={props.title}
      onClick={(e: MouseEvent) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (!active()) app.navigate(path());
      }}
    >
      {props.icon}
      {/* Icon links show their label from lg up: below that the nav would run under the Demo Mode switch. */}
      {props.icon ? (
        <span class="hidden lg:inline">{props.label}</span>
      ) : props.short ? (
        <>
          <span class="md:hidden">{props.short}</span>
          <span class="hidden md:inline">{props.label}</span>
        </>
      ) : (
        props.label
      )}
    </a>
  );
}

function TopBar(props: { onHome: () => void }): JSX.Element {
  return (
    <header class="h-16 border-b border-line bg-surface">
      <div class="mx-auto flex h-full max-w-[1360px] items-center gap-4 px-5 sm:gap-8 sm:px-10">
        <Button
          type="button"
          variant="ghost"
          onClick={props.onHome}
          // Override: brand wordmark (ink text, no box, 28px mark) — no Button variant renders a bare logo link.
          class="h-auto gap-2.5 px-0 text-h3 font-bold text-ink hover:bg-transparent hover:text-ink [&_svg]:size-7"
          aria-label="XrayAds home"
        >
          <Logo />
          <span class="hidden sm:inline">XrayAds</span>
        </Button>
        <nav class="flex min-w-0 items-center gap-0.5 sm:gap-1" aria-label="Primary">
          <RouteLink mode="audit" label="Audit" title="Audit one competitor's ads" />
          <RouteLink mode="find" label="Find competitors" short="Competitors" title="Find and compare your competitors" />
          <RouteLink path="/app/brands" label="Brands" title="Brands you've audited, with their saved profiles" icon={<GridIcon size={13} />} class="px-2 sm:px-2.5" />
          <RouteLink path={SEARCH_PATH} label="Search" title="Search every saved ad across brands — 0 credits" icon={<SearchIcon size={13} />} class="px-2 sm:px-2.5" />
          <span class="mx-1.5 hidden h-5 w-px bg-line md:block" aria-hidden="true" />
          <Button type="button" variant={app.sheet() === 'saved' ? 'secondary' : 'ghost'} size="xs" onClick={() => app.setSheet('saved')} aria-label={`Saved ads${saved().length ? ` (${saved().length})` : ''}`}>
            <BookmarkIcon size={13} />
            <span class="hidden lg:inline">Saved</span>
            <Show when={saved().length > 0}>
              <span class="font-mono text-micro text-ink-quiet">{saved().length}</span>
            </Show>
          </Button>
          <Button type="button" variant={app.sheet() === 'api' ? 'secondary' : 'ghost'} size="xs" onClick={() => app.setSheet('api')} class="hidden lg:inline-flex">
            API &amp; MCP
          </Button>
        </nav>
        <div class="ml-auto flex items-center gap-3">
          <Switch checked={app.demo()} onChange={() => app.toggleDemo()} class="flex items-center gap-2.5" aria-label="Toggle Demo Mode">
            <SwitchLabel class="hidden lg:inline">Demo Mode</SwitchLabel>
            <SwitchControl>
              <SwitchThumb />
            </SwitchControl>
          </Switch>
          <Tooltip openDelay={300}>
            <TooltipTrigger
              type="button"
              class={cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'hidden sm:flex')}
              onClick={() => app.setSheet('api')}
              aria-label="API and MCP setup"
            >
              <Bolt />
            </TooltipTrigger>
            <TooltipContent>API &amp; MCP</TooltipContent>
          </Tooltip>
          <Tooltip openDelay={300}>
            <TooltipTrigger
              as="a"
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              class={cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'hidden sm:flex')}
              aria-label="XrayAds on GitHub"
            >
              <GithubIcon />
            </TooltipTrigger>
            <TooltipContent>GitHub</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Command bar                                                         */
/* ------------------------------------------------------------------ */

function CommandBar(): JSX.Element {
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const pickedList = () => PLATFORMS.flatMap((p) => (app.auditProfiles()[p] ? [{ platform: p, name: app.auditProfiles()[p]!.name }] : []));
  const busy = () => (app.mode() === 'audit' ? teardown.running || app.auditStarting() : find.discovering || find.running);
  const submit = (e: Event) => {
    e.preventDefault();
    if (!app.query().trim()) return;
    if (app.mode() === 'audit') void runTeardown();
    else void runDiscover();
  };

  return (
    <section class="pt-7" aria-label="Command bar">
      <form onSubmit={submit} class="flex flex-wrap items-center gap-3">
        {/* The TextField root is the box (README TextField pattern); the primary search is 46px with a 1.5px ink border. */}
        <TextField
          value={app.query()}
          onChange={(v) => {
            // Profiles belong to the brand they were picked for: typing another brand drops them.
            if (app.mode() === 'audit') auditQueryChanged(v);
            else app.setQuery(v);
          }}
          class="flex h-11.5 min-w-60 flex-1 flex-row items-center gap-2.5 rounded-md border-[1.5px] border-ink bg-surface px-4 focus-within:ring-3 focus-within:ring-accent/20"
        >
          <SearchIcon size={17} class="flex-none text-accent" />
          <TextFieldInput
            placeholder={app.mode() === 'audit' ? 'Competitor brand or domain — e.g. allbirds.com' : 'Your domain or what you sell — e.g. hubspot.com'}
            // Override: borderless input inside the boxed root — TextFieldInput has no bare variant.
            class="h-auto rounded-none border-0 bg-transparent p-0 font-medium outline-none placeholder:font-normal focus-visible:ring-0"
            aria-label={app.mode() === 'audit' ? 'Competitor brand or domain' : 'Your domain or niche'}
            spellcheck={false}
            autocomplete="off"
          />
          <Show when={app.query().trim().length > 0}>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => app.setQuery('')} class="flex-none" aria-label="Clear input">
              <XIcon />
            </Button>
          </Show>
        </TextField>
        <Show when={app.mode() === 'audit'}>
          <Tooltip openDelay={300}>
            <TooltipTrigger
              as={Button}
              type="button"
              variant="outline"
              size="lg"
              class="flex-none"
              disabled={app.query().trim().length < 2}
              onClick={() => setPickerOpen(true)}
            >
              Profiles
              <Show when={pickedList().length > 0}>
                <span class="font-mono text-micro text-accent">{pickedList().length}</span>
              </Show>
            </TooltipTrigger>
            <TooltipContent>Pick this brand's exact page or advertiser on each platform</TooltipContent>
          </Tooltip>
        </Show>
        {/* Audit refreshes from the result header (Refresh ads / Re-analyze); Find keeps a one-shot toggle. */}
        <Show when={app.mode() === 'find'}>
          <Tooltip openDelay={300}>
            <TooltipTrigger as={Toggle} variant="fill" size="lg" pressed={app.fresh()} onChange={app.setFresh} class="flex-none">
              <span class={cn('block size-1.5 rounded-full', app.fresh() ? 'bg-signal-bright' : 'bg-ink-faint')} aria-hidden="true" />
              Fresh fetch
            </TooltipTrigger>
            <TooltipContent>Skip saved results for the next search only</TooltipContent>
          </Tooltip>
        </Show>
        <Button type="submit" size="lg" disabled={busy() || !app.query().trim()}>
          <Show when={busy()} fallback={<>{app.mode() === 'audit' ? 'Run teardown' : 'Find competitors'} <ArrowRight /></>}>
            {/* No spinner: the page below shows real progress (cards, rows, step line). */}
            {app.mode() === 'audit' ? (app.auditStarting() && !teardown.running ? 'Opening…' : 'Running teardown…') : find.discovering ? 'Finding competitors…' : 'Comparing…'}
          </Show>
        </Button>
      </form>

      <div class="mt-3.5 flex flex-wrap items-center gap-2.5">
        <For each={PLATFORMS}>
          {(p) => <PlatformPill platform={p} />}
        </For>

        <CountryPicker value={app.country()} onChange={(c) => app.setCountry(c)} />
      </div>

      <Show when={app.mode() === 'audit' && pickedList().length > 0}>
        <div class="mt-3 flex flex-wrap items-center gap-2 text-small text-ink-quiet" data-name="Picked profiles">
          <span>Exact profiles:</span>
          <For each={pickedList()}>
            {(p) => (
              <Badge variant="info" size="lg">
                <PlatformIcon platform={p.platform} size={12} />
                {p.name}
              </Badge>
            )}
          </For>
          <span>· other platforms look up by name</span>
          <Button type="button" variant="link" size="xs" onClick={() => app.saveAuditProfiles({})}>
            Clear
          </Button>
        </div>
      </Show>

      <ProfilePicker
        open={pickerOpen()}
        onOpenChange={setPickerOpen}
        initialQuery={app.query()}
        initialProfiles={app.auditProfiles()}
        title="Pick the brand's exact profiles"
        confirmLabel="Use these profiles"
        onConfirm={(pick) => app.saveAuditProfiles(pick.profiles)}
      />
    </section>
  );
}

function PlatformPill(props: { platform: Platform }): JSX.Element {
  const selected = () => app.platforms().includes(props.platform);
  const status = (): PlatformStatus | undefined => teardown.platforms.find((p) => p.platform === props.platform);
  const activeRun = () => app.mode() === 'audit' && teardown.running && selected();
  const state = () => {
    if (activeRun() && !status()) return 'fetching';
    const s = status();
    if (!s) return selected() ? 'on' : 'off';
    return s.status;
  };
  const label = () => {
    // Counts belong to the teardown currently on screen; hide them while in Find/Compare mode.
    if (app.mode() !== 'audit') return '';
    const s = status();
    if (activeRun() && !s) return '…';
    if (!s) return selected() ? '' : '—';
    if (s.status === 'error') return '!';
    if (s.status === 'unavailable') return 'n/a';
    if (s.status === 'skipped') return '—';
    // Ads on screen from this platform under the other filters (format, status, days, search) — so the pill
    // always matches what the grid shows when it's on.
    return String(platformCounts()[props.platform] ?? 0);
  };
  const title = () => {
    const s = status();
    const base = `${PLATFORM_LABEL[props.platform]} — click to include or exclude`;
    if (state() === 'fetching') return `${base} · fetching ads`;
    return s?.message ? `${base} · ${s.message}` : base;
  };
  // Status lives quietly in the count slot ('…' while fetching, then the count in its tone) — no animated loader:
  // the old `xr-pulse` ring on the square icon box read as a flickering tinted square. The chip variant owns
  // border, radius and height.
  const countTone = () =>
    state() === 'error' || state() === 'unavailable'
      ? 'text-warn'
      : state() === 'empty' || state() === 'skipped' || state() === 'fetching'
        ? 'text-ink-faint'
        : 'text-ink-quiet';
  return (
    <Tooltip openDelay={300}>
      <TooltipTrigger as={Toggle} variant="chip" pressed={selected()} aria-busy={state() === 'fetching'} onChange={() => app.togglePlatform(props.platform)}>
        <PlatformIcon platform={props.platform} size={14} class={selected() ? '' : 'opacity-40'} />
        {PLATFORM_SHORT[props.platform]}
        <Show when={label()}>
          <span class={cn('font-mono text-micro font-medium', countTone())}>{label()}</span>
        </Show>
      </TooltipTrigger>
      <TooltipContent>{title()}</TooltipContent>
    </Tooltip>
  );
}

/**
 * One plain-language line under the page title.
 *   Done:    "Ridgeline Supply is running ads on all 4 platforms, with 24 active. Their longest-running ad started 214 days ago — it seems to be working for them."
 *   Running: live progress ("2 of 4 platforms done · analyzing 7 of 24 ads") with a thin progress bar.
 */
function RunSummary(): JSX.Element {
  const donePlatforms = () => teardown.platforms.length;
  const totalPlatforms = () => teardown.platforms.length || app.platforms().length;
  const fetchingPhase = () => teardown.running && !teardown.timings;

  /** Overall completion: platforms fetched carry 35%, ad analysis carries 65%. Clamped 0–100. */
  const pct = () => {
    const fetchShare = donePlatforms() / Math.max(1, totalPlatforms());
    const analysisShare = teardown.analysisTotal > 0 ? teardown.analyzedCount / teardown.analysisTotal : 0;
    return Math.max(0, Math.min(100, Math.round((fetchShare * 0.35 + analysisShare * 0.65) * 100)));
  };

  const progressText = () => {
    const parts = [`${donePlatforms()} of ${totalPlatforms()} platforms done`];
    if (teardown.ads.length > 0) parts.push(`${teardown.ads.length} ads fetched`);
    if (teardown.analysisTotal > 0) parts.push(`analyzing ${teardown.analyzedCount} of ${teardown.analysisTotal} ads`);
    return parts.join(' · ');
  };

  return (
    <div class="mt-2" aria-live="polite" data-name="Run summary">
      <Show
        when={fetchingPhase()}
        fallback={<Insight />}
      >
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-quiet">
          <Bolt size={12} class="flex-none text-accent" />
          <span class="font-mono text-micro">{progressText()}</span>
          <Progress value={pct()} size="sm" aria-label="Teardown progress" class="hidden w-24 flex-none sm:flex" />
        </div>
      </Show>
    </div>
  );
}

const FORMAT_WORD: Record<string, string> = { text: 'text ads', image: 'image ads', video: 'video ads', carousel: 'carousels', unknown: 'ads' };

/** "5 years", "8 months", "26 days". */
function humanDuration(days: number): string {
  if (days >= 730) return `${Math.floor(days / 365)} years`;
  if (days >= 365) return 'over a year';
  if (days >= 60) return `${Math.floor(days / 30)} months`;
  return `${days} day${days === 1 ? '' : 's'}`;
}

function listWords(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * The first lines a customer reads, all from the ads themselves: what's live and where, what they mostly run,
 * how fast they're launching, and the longest-running ad with its hook. Longevity is the only performance signal.
 */
function Insight(): JSX.Element {
  const name = () => brandName();
  const live = () => teardown.ads.filter((a) => a.status === 'active');
  const where = () => PLATFORMS.filter((p) => live().some((a) => a.platform === p)).map((p) => PLATFORM_SHORT[p]);
  const mix = () => {
    const counts = new Map<string, number>();
    for (const a of live()) {
      const key = `${PLATFORM_SHORT[a.platform]} ${FORMAT_WORD[a.media_type] ?? 'ads'}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
  };
  const fresh = () => live().filter((a) => a.days_running != null && a.days_running <= 30).length;
  const longest = () => live().filter((a) => a.days_running != null).sort((a, b) => b.days_running! - a.days_running!)[0] ?? null;
  const longestLine = () => {
    const a = longest();
    if (!a) return '';
    const text = hookText(a.analysis?.hook, name(), a.advertiser) || a.headline?.trim() || (a.copy || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
    return text.length > 72 ? `${text.slice(0, 70).trimEnd()}…` : text;
  };
  const since = () => {
    const d = longest()?.started_at ? new Date(longest()!.started_at!) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : null;
  };
  return (
    <p class="max-w-[900px] text-body leading-relaxed text-ink" data-name="Run insight">
      <Show
        when={live().length > 0}
        fallback={
          <>
            <b class="font-semibold">{name()}</b> has no ads running right now
            {stoppedTotal() > 0 ? <> — <b class="font-mono font-semibold">{stoppedTotal()}</b> stopped recently.</> : '.'}
          </>
        }
      >
        <b class="font-semibold">{name()}</b> has <b class="font-mono font-semibold">{live().length}</b> {live().length === 1 ? 'ad' : 'ads'} running right now on {listWords(where())}
        <Show when={stoppedTotal() > 0}>
          , plus <b class="font-mono font-semibold">{stoppedTotal()}</b> stopped recently
        </Show>
        .{' '}
        <Show when={mix().length > 0}>
          Most are {mix()[0]![0]} (<span class="font-mono">{mix()[0]![1]}</span>)
          <Show when={mix()[1]}>
            {(m) => (
              <>
                {' '}and {m()[0]} (<span class="font-mono">{m()[1]}</span>)
              </>
            )}
          </Show>
          .{' '}
        </Show>
        <Show when={fresh() > 0} fallback={<>No new ads in the last 30 days. </>}>
          <b class="font-mono font-semibold">{fresh()}</b> launched in the last 30 days{fresh() >= 5 ? ', so they are actively testing new creative' : ''}.{' '}
        </Show>
        <Show when={longest()?.days_running}>
          {(days) => (
            <>
              Their longest-running ad has been live for <b class="font-semibold">{humanDuration(days())}</b>
              {since() ? ` (since ${since()})` : ''}
              {longestLine() ? <>: “{longestLine()}”</> : null} — a strong sign it works.
            </>
          )}
        </Show>
      </Show>
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* Teardown view                                                       */
/* ------------------------------------------------------------------ */

function TeardownView(): JSX.Element {
  return (
    <>
      <Show when={teardown.brand || teardown.running} fallback={<EmptyState />}>
        <TitleRow />
        <DemoLine notices={teardown.notices} />
        <Notices />
        <PlaybookStrip />
        <FilterBar />
        <AdGrid />
      </Show>
    </>
  );
}

function TitleRow(): JSX.Element {
  const [copied, setCopied] = createSignal(false);
  const brand = () => teardown.brand;
  const copy = async () => {
    const ok = await copyText(teardown.markdown);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <section class="mt-8">
      <div class="flex flex-wrap items-end gap-4">
        <h1 class="min-w-0 text-h1 font-bold">
          <Show when={brand()} fallback={<>Tearing down {teardownQuery()}…</>}>
            What {brandName()} is betting on right now
          </Show>
        </h1>
        <Show when={brand()}>
          <div class="ml-auto flex items-center gap-2">
            <Show when={!teardown.running && teardown.mode === 'live'}>
              <Tooltip openDelay={300}>
                <TooltipTrigger
                  as={Button}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={app.auditStarting()}
                  onClick={() => void refreshTeardown('ads')}
                >
                  <RefreshIcon /> Refresh ads
                </TooltipTrigger>
                <TooltipContent>Fetch the latest ads now. Ads already broken down keep their analysis; only new ones are analyzed.</TooltipContent>
              </Tooltip>
              <Tooltip openDelay={300}>
                <TooltipTrigger
                  as={Button}
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={app.auditStarting()}
                  onClick={() => void refreshTeardown('analysis')}
                >
                  Re-analyze
                </TooltipTrigger>
                <TooltipContent>Redo every ad breakdown and the playbook with the AI (uses paid calls)</TooltipContent>
              </Tooltip>
            </Show>
            <Button type="button" variant="outline" size="sm" onClick={copy} disabled={!teardown.markdown}>
              <Show when={copied()} fallback={<><CopyIcon /> Copy Markdown</>}>
                ✓ Copied
              </Show>
            </Button>
          </div>
        </Show>
      </div>
      <SourceLine />
      <RunSummary />
    </section>
  );
}

function agoText(ms: number): string {
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/** Where this audit came from: a reopened saved audit costs nothing; a new run says what it reused. */
function SourceLine(): JSX.Element {
  const src = () => app.auditSource();
  const cachedBreakdowns = () => teardown.ads.filter((a) => a.analysis_cached).length;
  return (
    <Show when={!teardown.running && teardown.brand && src()}>
      {(s) => (
        <p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-micro text-ink-quiet" data-name="Audit source">
          <Show
            when={s().reused}
            fallback={
              <>
                <span class="inline-block size-1.5 rounded-full bg-signal-bright" aria-hidden="true" />
                <span>{teardown.mode === 'demo' ? 'Demo run' : 'Live run'} · finished {s().finishedAt ? agoText(s().finishedAt!) : 'just now'}</span>
                <Show when={cachedBreakdowns() > 0}>
                  <span>· {cachedBreakdowns()} {cachedBreakdowns() === 1 ? 'breakdown' : 'breakdowns'} reused from the index</span>
                </Show>
              </>
            }
          >
            <span class="inline-block size-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span>Saved audit · {s().finishedAt ? agoText(s().finishedAt!) : 'recently'} · 0 credits · 0 AI calls</span>
          </Show>
        </p>
      )}
    </Show>
  );
}

function teardownQuery(): string {
  return teardown.query || 'this brand';
}

/** Notices that only say "this is demo data" collapse into one quiet line instead of amber banners. */
function isDemoNotice(n: string): boolean {
  return n.startsWith('Demo mode:') || n.startsWith('Demo fixture:') || n.includes('demo fixtures') || n.includes('demo fixture set');
}

function DemoLine(props: { notices: string[] }): JSX.Element {
  return (
    <Show when={props.notices.some(isDemoNotice)}>
      <p class="mt-2 text-small text-ink-quiet">Demo data — sample brands and ads for preview. Turn Demo Mode off to fetch live results.</p>
    </Show>
  );
}

function Notices(): JSX.Element {
  const real = () => teardown.notices.filter((n) => !isDemoNotice(n));
  return (
    <Show when={real().length > 0}>
      <div class="mt-4 space-y-2">
        <For each={real()}>{(n) => <Alert variant="warning">{n}</Alert>}</For>
      </div>
    </Show>
  );
}

function FilterBar(): JSX.Element {
  // Only formats this teardown has (plus the selected one), each with its count under the other filters.
  const formats = () => FORMAT_FILTERS.filter((f) => f.key === 'all' || f.key === filters.formatFilter() || teardown.ads.some((a) => a.media_type === f.key));
  return (
    <section class="mt-6 flex flex-wrap items-center gap-2.5" aria-label="Filter ads">
      {/* Override: on narrow screens the format track scrolls sideways instead of widening the page. */}
      <ToggleGroup variant="segmented" size="sm" value={filters.formatFilter()} onChange={(v) => v && filters.setFormatFilter(v as FormatFilter)} class="max-w-full overflow-x-auto">
        <For each={formats()}>
          {(f) => (
            <ToggleGroupItem value={f.key}>
              {f.label} <span class="font-mono text-micro text-ink-faint">{formatCounts()[f.key] ?? 0}</span>
            </ToggleGroupItem>
          )}
        </For>
      </ToggleGroup>

      <Select<string>
        options={['0', '30', '90', '180']}
        value={String(filters.minDays())}
        onChange={(v) => {
          if (!v) return;
          filters.setMinDays(Number(v));
          // "Running ≥ N days" and "New ≤ 14 days" can't both hold: picking a minimum turns New off.
          if (Number(v) > 0) filters.setOnlyNew(false);
        }}
        itemComponent={(p) => (
          <SelectItem item={p.item}>{p.item.rawValue === '0' ? 'any days' : `${p.item.rawValue} days`}</SelectItem>
        )}
      >
        <SelectTrigger size="sm" aria-label="Minimum days running">
          Running ≥
          <SelectValue class="font-mono font-semibold">{filters.minDays() === 0 ? 'any days' : `${filters.minDays()} days`}</SelectValue>
        </SelectTrigger>
        <SelectContent />
      </Select>

      <ToggleGroup variant="segmented" size="sm" value={filters.statusFilter()} onChange={(v) => v && filters.setStatusFilter(v as 'active' | 'stopped')}>
        <ToggleGroupItem value="active">Active {activeCount()}</ToggleGroupItem>
        <ToggleGroupItem value="stopped">Stopped {stoppedCount()}</ToggleGroupItem>
      </ToggleGroup>

      <Tooltip openDelay={300}>
        <TooltipTrigger as={Toggle} variant="chip" pressed={filters.onlyNew()} onChange={(v: boolean) => { filters.setOnlyNew(v); if (v) filters.setMinDays(0); }} class="h-9">
          New <span class="font-mono text-micro text-ink-faint">≤ {NEW_AD_DAYS}d · {newCount()}</span>
        </TooltipTrigger>
        <TooltipContent>Only ads launched in the last {NEW_AD_DAYS} days — the fresh creative they're testing now</TooltipContent>
      </Tooltip>

      {/* The TextField root is the box (README TextField pattern): 36px to match the row, line-strong like the selects. */}
      <TextField
        value={filters.search()}
        onChange={(v) => filters.setSearch(v)}
        class="inline-flex h-9 w-[210px] flex-row items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-ink-faint transition-colors duration-150 ease-snap hover:border-ink-faint focus-within:border-ink focus-within:ring-3 focus-within:ring-accent/20"
      >
        <SearchIcon size={13} class="flex-none" />
        <TextFieldInput
          placeholder="Search copy or hook"
          // Override: borderless 13px input inside the boxed root — TextFieldInput has no bare/sm variant.
          class="h-auto rounded-none border-0 bg-transparent p-0 text-small outline-none focus-visible:ring-0"
          aria-label="Search ad copy or hook"
        />
      </TextField>

      <Select<string>
        options={['longest', 'newest', 'platform']}
        value={filters.sort()}
        onChange={(v) => v && filters.setSort(v as SortKey)}
        itemComponent={(p) => <SelectItem item={p.item}>{SORT_LABELS[p.item.rawValue] ?? p.item.rawValue}</SelectItem>}
      >
        <SelectTrigger size="sm" aria-label="Sort ads">
          Sort:
          <SelectValue class="font-semibold">{SORT_LABELS[filters.sort()]}</SelectValue>
        </SelectTrigger>
        <SelectContent />
      </Select>

      <Show when={hasActiveFilters()}>
        <Button type="button" variant="link" size="xs" onClick={clearAllFilters}>
          Clear filters
        </Button>
      </Show>

      <span class="ml-auto text-small text-ink-quiet">
        <b class="font-mono font-semibold text-ink">{filteredAds().length}</b> of {teardown.ads.length} ads match
        <Show when={teardown.totalAds > teardown.ads.length}>
          {' '}· analyzed sample of {teardown.totalAds} fetched
        </Show>
      </span>
    </section>
  );
}

/** 1 → 2 → 4 columns at the design breakpoints (sm 640, xl 1280), tracked with matchMedia. */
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

function AdGrid(): JSX.Element {
  const showSkeletons = () => teardown.running && teardown.ads.length === 0;
  const columnCount = useColumnCount();
  // Masonry that keeps the sort order reading left to right: ad i goes to column i mod n (CSS columns would
  // fill column 1 top to bottom first, so "longest running" would read down instead of across).
  const columns = () => {
    const n = columnCount();
    const cols: AdWithAnalysis[][] = Array.from({ length: n }, () => []);
    filteredAds().forEach((ad, i) => cols[i % n]!.push(ad));
    return cols;
  };
  const analyzingMore = () => teardown.running && teardown.analyzedCount < teardown.analysisTotal;
  return (
    <Show when={teardown.ads.length > 0 || showSkeletons()} fallback={<GridEmpty />}>
      <Show when={showSkeletons()}>
        <section class="mt-4 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading ads">
          <For each={Array.from({ length: columnCount() }, (_, i) => i)}>{(i) => <SkeletonCard tall={i % 2 === 1} />}</For>
        </section>
      </Show>
      <Show when={filteredAds().length > 0} fallback={<Show when={!showSkeletons()}><GridEmpty filtered /></Show>}>
        <section class="mt-4 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ad creative grid">
          <For each={columns()}>
            {(col, c) => (
              <div class="min-w-0">
                <For each={col}>{(ad) => <AdCard ad={ad} brandName={brandName()} />}</For>
                <Show when={analyzingMore() && c() === (filteredAds().length % columnCount())}>
                  <SkeletonCard />
                </Show>
              </div>
            )}
          </For>
        </section>
      </Show>
      <Show when={blankCount() > 0 || filters.showBlank()}>
        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-4 py-3 text-small text-ink-quiet" data-name="Ads without a preview">
          <Show when={!filters.showBlank()} fallback={<span>Showing ads the ad library returned without a preview or text.</span>}>
            <span>
              <b class="font-mono font-semibold text-ink">{blankCount()}</b> more ad{blankCount() === 1 ? '' : 's'} came back with no preview and no text (mostly Google video ads) — nothing to see or analyze.
            </span>
          </Show>
          <Button type="button" variant="link" size="xs" onClick={() => filters.setShowBlank(!filters.showBlank())}>
            {filters.showBlank() ? 'Hide them' : 'Show them'}
          </Button>
        </div>
      </Show>
    </Show>
  );
}

function GridEmpty(props: { filtered?: boolean }): JSX.Element {
  return (
    <Card class="mt-6">
      <CardContent class="px-8 py-12 text-center">
        <div class="mx-auto mb-3 flex size-11 items-center justify-center rounded-md bg-sunken text-ink-quiet">
          <SearchIcon size={18} />
        </div>
        <Show
          when={props.filtered}
          fallback={
            <>
              <h3 class="text-h3 font-semibold">No ads to show yet</h3>
              <p class="mx-auto mt-1.5 max-w-[440px] text-body text-ink-quiet">
                {teardown.running ? 'Fetching across ad libraries — cards will appear as soon as the first platform answers.' : 'Nothing was returned for this brand. Try the full domain, widen the country, or fetch fresh.'}
              </p>
            </>
          }
        >
          <h3 class="text-h3 font-semibold">No ads match these filters</h3>
          <p class="mx-auto mt-1.5 max-w-[440px] text-body text-ink-quiet">Loosen the days-running threshold, switch back to Active, or clear the search.</p>
          <Button type="button" variant="dark" size="sm" onClick={clearAllFilters} class="mt-4">
            Clear filters
          </Button>
        </Show>
      </CardContent>
    </Card>
  );
}

function EmptyState(): JSX.Element {
  const brands = () => app.config()?.demo_brands ?? [];
  return (
    <Card class="mt-8">
      <CardContent class="px-7 py-9 sm:px-10">
        <h1 class="max-w-[720px] text-h1 font-bold">
          See every ad a competitor is running — ranked by how long it has survived.
        </h1>
        <p class="mt-3 max-w-[620px] text-body leading-relaxed text-ink-quiet">
          Type a brand or domain above. XrayAds fetches Meta, Google/YouTube, TikTok and LinkedIn ads in parallel, ranks them by longevity, and explains each hook, angle and offer in seconds.
        </p>
        {/* Sample brands are demo fixtures: only offered in Demo Mode, never as live (paid) runs. */}
        <Show when={app.demo() && brands().length > 0}>
          <div class="mt-6">
            <div class="mb-2.5 text-small font-semibold text-ink-quiet">Try a demo teardown</div>
            <div class="flex flex-wrap gap-2.5">
              <For each={brands()}>
                {(b) => (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void runTeardown(b.query)}
                    // Override: inset the 28px leading tile to match its 5px vertical inset in the 40px button.
                    class="pl-1.5"
                  >
                    <span class="flex size-7 items-center justify-center rounded-md bg-ink font-mono text-micro font-bold text-white">{b.name.slice(0, 2).toUpperCase()}</span>
                    {b.name}
                    <span class="font-mono text-micro font-normal text-ink-faint">{b.category}</span>
                  </Button>
                )}
              </For>
            </div>
          </div>
        </Show>
        <Show when={!app.demo()}>
          <RecentAudits />
        </Show>
      </CardContent>
    </Card>
  );
}

interface RecentBrand {
  query: string;
  domain: string | null;
  display_name: string | null;
  last_fetched_at: string | null;
  active_ads?: number;
}

/** Brands already in the index: one click reopens a recent audit for free (or refreshes an older one). */
function RecentAudits(): JSX.Element {
  const [list, setList] = createSignal<RecentBrand[] | null>(null);
  onMount(async () => {
    try {
      const res = await apiGet<{ brands?: RecentBrand[] }>('/api/brands');
      // Only brands with ads running now: a brand whose ads all stopped is not a useful one-click demo.
      setList((res.brands ?? []).filter((b) => b.last_fetched_at && (b.active_ads ?? 1) > 0).slice(0, 8));
    } catch {
      setList([]);
    }
  });
  const recent = (b: RecentBrand) => Boolean(b.last_fetched_at && Date.now() - Date.parse(b.last_fetched_at) < 20 * 3_600_000);
  return (
    <Show
      when={(list() ?? []).length > 0}
      fallback={<p class="mt-5 text-small text-ink-quiet">Live mode fetches the real ad libraries. Turn Demo Mode on to explore sample data with zero keys.</p>}
    >
      <div class="mt-6" data-name="Recent audits">
        <div class="mb-2.5 text-small font-semibold text-ink-quiet">Already in the index — reopen in one click</div>
        <div class="flex flex-wrap gap-2.5">
          <For each={list()!}>
            {(b) => (
              <Button type="button" variant="outline" onClick={() => void runTeardown(b.query)} class="pl-1.5">
                <SiteIcon domain={b.domain ?? ''} name={b.display_name ?? b.query} size={28} class="rounded-md" />
                {b.display_name ?? b.query}
                <Show when={recent(b)}>
                  <span class="font-mono text-micro font-normal text-ink-faint">0 credits</span>
                </Show>
              </Button>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
}

function Footer(): JSX.Element {
  return (
    <footer class="mt-11 flex flex-wrap items-center justify-between gap-3 border-t border-line pb-9 pt-5 text-small text-ink-quiet">
      <div class="flex items-center gap-2">
        <Logo size={18} /> XrayAds · open source under MIT
      </div>
      <a href="https://github.com/fardeenxyz/xrayads" target="_blank" rel="noopener noreferrer" class="hover:text-ink">
        GitHub
      </a>
    </footer>
  );
}
