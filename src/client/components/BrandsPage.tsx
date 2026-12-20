import { For, Show, createEffect, createSignal, on, onCleanup, onMount, type JSX } from 'solid-js';
import type { AdWithAnalysis, BrandChanges, BrandListEntry, Platform, TrackResult } from '../../shared/types';
import { PLATFORMS } from '../../shared/types';
import { apiGet, apiPut } from '../lib/api';
import { PLATFORM_SHORT, relativeAge } from '../lib/creative';
import { ROUTE_PATH, app, clearRunInUrl, runTeardown, setBrowseAds } from '../lib/store';
import { cn } from '../lib/utils';
import { AdCard, SkeletonCard } from './AdCard';
import { ArrowRight, BellIcon, PlatformIcon, XIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Skeleton } from './ui/skeleton';

interface BrandListResponse {
  mode?: 'demo' | 'live';
  brands: BrandListEntry[];
  tracking?: { count: number; limit: number };
  notice?: string;
}

const DEFAULT_LIMIT = 10;

function auditedLabel(iso: string | null): string {
  if (!iso) return 'Not audited yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not audited yet';
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return 'Audited today';
  if (days === 1) return 'Audited yesterday';
  if (days < 30) return `Audited ${days} days ago`;
  return `Audited ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

/** "3 h ago" from an ISO time (null-safe). */
function agoLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? relativeAge(Math.max(0, (Date.now() - t) / 1000)) : null;
}

/** Reopen a brand on the Audit page (its saved profiles come along automatically). */
function openBrand(q: string): void {
  // Forget the previous audit's link first, so a failed start never leaves the old brand's ?run= behind.
  clearRunInUrl('audit');
  app.navigate(ROUTE_PATH.audit);
  void runTeardown(q);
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
 * Brands: every brand you've audited, with the exact profiles saved for it. Track one (the bell) and XrayAds
 * re-checks its ad libraries on a schedule — ad lists only, no AI — so "What's new" shows the ads it launched and stopped.
 */
export function BrandsPage(): JSX.Element {
  const [brands, setBrands] = createSignal<BrandListEntry[] | null>(null);
  const [listMode, setListMode] = createSignal<'demo' | 'live'>('live');
  const [limit, setLimit] = createSignal(DEFAULT_LIMIT);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [trackNote, setTrackNote] = createSignal<string | null>(null);
  const [pending, setPending] = createSignal<string | null>(null);
  const [openId, setOpenId] = createSignal<string | null>(null);
  const demoList = () => listMode() === 'demo';
  const trackedCount = () => (brands() ?? []).filter((b) => b.tracked).length;
  let loadSeq = 0;

  async function load(demo: boolean): Promise<void> {
    const seq = ++loadSeq;
    setNotice(null);
    setTrackNote(null);
    setOpenId(null);
    // Switching between Demo and live: drop the other mode's cards at once, so a bell can't act on them meanwhile.
    if ((demo ? 'demo' : 'live') !== listMode()) setBrands(null);
    try {
      const res = await apiGet<BrandListResponse>(`/api/brands?demo=${demo ? 1 : 0}`);
      if (seq !== loadSeq) return;
      if (res.notice) {
        setBrands(null);
        setNotice(res.notice);
        return;
      }
      setListMode(res.mode === 'demo' ? 'demo' : 'live');
      setLimit(res.tracking?.limit ?? DEFAULT_LIMIT);
      setBrands(res.brands ?? []);
    } catch {
      if (seq !== loadSeq) return;
      setBrands(null);
      setNotice('Saved brands are unavailable right now.');
    }
  }

  // Wait for the config (it decides Demo Mode), then reload whenever Demo Mode is switched.
  createEffect(
    on([() => app.config(), () => app.demo()], ([cfg, demo]) => {
      if (cfg) void load(demo);
      else if (app.errorMsg()) setNotice('Saved brands are unavailable right now.');
    }),
  );
  onCleanup(() => setBrowseAds([]));

  const patchBrand = (id: string, tracked: boolean) => setBrands((list) => (list ?? []).map((b) => (b.id === id ? { ...b, tracked } : b)));

  async function toggleTrack(b: BrandListEntry): Promise<void> {
    const next = !b.tracked;
    setTrackNote(null);
    // Demo cards, or live cards while Demo Mode is switching on: never a live write.
    if (demoList() || app.demo()) {
      if (!demoList()) return;
      // Demo fixtures are never saved: the bell previews tracking for this visit only.
      if (next && trackedCount() >= limit()) {
        setTrackNote(`You can track up to ${limit()} brands. Untrack one first.`);
        return;
      }
      patchBrand(b.id, next);
      setTrackNote('Demo Mode: tracking is a preview here and isn\'t saved. Turn Demo Mode off to track real brands.');
      return;
    }
    setPending(b.id);
    const seq = loadSeq;
    try {
      const res = await apiPut<TrackResult>(`/api/brands/${encodeURIComponent(b.id)}/track`, { tracked: next });
      if (seq !== loadSeq) return; // the list was reloaded (e.g. Demo Mode switched) meanwhile
      patchBrand(b.id, res.tracked);
      setLimit(res.tracked_limit);
      setTrackNote(res.message);
    } catch (err) {
      if (seq === loadSeq) setTrackNote(err instanceof Error ? err.message : 'Tracking is unavailable right now.');
    } finally {
      setPending(null);
    }
  }

  const openBrandEntry = () => (brands() ?? []).find((b) => b.id === openId()) ?? null;

  return (
    <section class="mt-8 xr-fade-up" data-name="Brands page">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-h1 font-bold">Brands</h1>
          <p class="mt-1.5 max-w-[640px] text-body text-ink-quiet">
            Every brand you've audited. Track up to {limit()} with the bell: a scheduled refresh re-checks their ad libraries (no AI calls), and What's new shows what they launched and stopped.
          </p>
        </div>
        <div class="flex items-center gap-2.5">
          <Show when={brands()}>
            <Badge variant={trackedCount() > 0 ? 'info' : 'secondary'} size="lg" data-name="Tracked count">
              <BellIcon size={13} filled={trackedCount() > 0} />
              Tracking {trackedCount()} of {limit()}
            </Badge>
          </Show>
          <Button type="button" variant="outline" size="sm" onClick={() => app.navigate(ROUTE_PATH.audit)}>
            New audit <ArrowRight />
          </Button>
        </div>
      </div>

      <Show when={demoList() && brands()}>
        <p class="mt-4 text-small text-ink-quiet" data-name="Demo note">
          Sample brands (fictional). Tracking here is a preview: nothing is saved in Demo Mode.
        </p>
      </Show>

      <Show when={notice()}>
        <p class="mt-4 rounded-md border border-warn bg-warn-soft px-4 py-3 text-small text-warn-ink" role="status">
          {notice()} Run an audit from the Audit page; brands will appear here once the list loads.
        </p>
      </Show>

      <Show when={trackNote()}>
        <p class="mt-4 rounded-md border border-line bg-surface px-4 py-2.5 text-small text-ink-quiet" role="status" data-name="Track note">
          {trackNote()}
        </p>
      </Show>

      {/* Keyed on the id: another brand remounts the panel; toggling the bell only updates it. */}
      <Show when={openBrandEntry() ? openId() : null} keyed>
        {(id) => {
          const initial = openBrandEntry()!;
          return <WhatsNewPanel brand={(brands() ?? []).find((b) => b.id === id) ?? initial} demo={demoList()} onClose={() => setOpenId(null)} />;
        }}
      </Show>

      <div class="mt-6">
        <Show
          when={brands()}
          fallback={
            <Show when={!notice()}>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <For each={[0, 1, 2]}>
                  {() => (
                    <Card>
                      <CardContent class="p-5">
                        <Skeleton class="h-4 w-1/2" />
                        <Skeleton class="mt-3 h-3 w-1/3" />
                        <Skeleton class="mt-5 h-6 w-2/3" />
                      </CardContent>
                    </Card>
                  )}
                </For>
              </div>
            </Show>
          }
        >
          {(list) => (
            <Show
              when={list().length > 0}
              fallback={
                <Card>
                  <CardContent class="px-8 py-12 text-center">
                    <h2 class="text-h3 font-semibold">No brands yet</h2>
                    <p class="mx-auto mt-1.5 max-w-[420px] text-body text-ink-quiet">
                      Run an audit or find your competitors, and every brand you touch shows up here, ready to track.
                    </p>
                    <Button type="button" variant="dark" size="sm" class="mt-4" onClick={() => app.navigate(ROUTE_PATH.audit)}>
                      Audit a brand <ArrowRight />
                    </Button>
                  </CardContent>
                </Card>
              }
            >
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <For each={list()}>
                  {(b) => (
                    <BrandCard
                      b={b}
                      open={openId() === b.id}
                      pending={pending() === b.id}
                      onToggleTrack={() => void toggleTrack(b)}
                      onWhatsNew={() => setOpenId((id) => (id === b.id ? null : b.id))}
                    />
                  )}
                </For>
              </div>
            </Show>
          )}
        </Show>
      </div>
    </section>
  );
}

function BrandCard(props: { b: BrandListEntry; open: boolean; pending: boolean; onToggleTrack: () => void; onWhatsNew: () => void }): JSX.Element {
  const b = () => props.b;
  const name = () => b().display_name ?? b().query;
  const picked = () => PLATFORMS.filter((p): p is Platform => Boolean(b().profiles?.[p]));
  const status = () => {
    if (!b().tracked) return auditedLabel(b().last_fetched_at);
    const checked = agoLabel(b().last_refreshed_at);
    return checked ? `Tracked · checked ${checked}` : 'Tracked · first check pending';
  };
  return (
    <Card class={cn('flex flex-col transition-shadow duration-150 ease-snap', props.open && 'border-accent ring-2 ring-accent/30')} data-name={`Brand card · ${b().id}`}>
      <CardContent class="flex flex-1 flex-col p-5">
        <div class="flex items-start gap-3">
          <SiteIcon domain={b().domain ?? b().id} name={name()} size={36} />
          <div class="min-w-0 flex-1">
            <div class="truncate text-h3 font-semibold">{name()}</div>
            <div class="truncate font-mono text-micro text-ink-faint">{b().domain ?? b().query}</div>
          </div>
          <Button
            type="button"
            variant={b().tracked ? 'secondary' : 'ghost'}
            size="icon-sm"
            class={cn('flex-none', b().tracked && 'bg-accent-soft text-accent hover:text-accent')}
            aria-pressed={b().tracked}
            aria-label={b().tracked ? `Stop tracking ${name()}` : `Track ${name()}: re-check its ads on a schedule`}
            title={b().tracked ? 'Tracking: re-checked by the scheduled refresh. Click to stop.' : 'Track: re-check its ad libraries for new ads on a schedule'}
            disabled={props.pending}
            onClick={() => props.onToggleTrack()}
            data-name="Track toggle"
          >
            <BellIcon filled={b().tracked} />
          </Button>
        </div>
        <div class="mt-4 flex flex-wrap gap-1.5">
          <Show when={b().new_ads_7d > 0}>
            <Badge variant="success" title="Ads first seen in the last 7 days" data-name="New this week">
              +{b().new_ads_7d} new this week
            </Badge>
          </Show>
          <Show when={picked().length > 0} fallback={<Show when={b().new_ads_7d === 0}><span class="text-small text-ink-faint">Automatic profiles</span></Show>}>
            <For each={picked()}>
              {(p) => (
                <Badge variant="info" title={b().profiles![p]!.name}>
                  <PlatformIcon platform={p} size={11} />
                  {PLATFORM_SHORT[p]}
                </Badge>
              )}
            </For>
          </Show>
        </div>
        <div class="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3.5">
          <span class={cn('min-w-0 truncate text-small', b().tracked ? 'text-accent' : 'text-ink-quiet')}>{status()}</span>
          <div class="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant={props.open ? 'secondary' : 'ghost'}
              size="sm"
              aria-expanded={props.open}
              onClick={() => props.onWhatsNew()}
              data-name="What's new button"
            >
              What's new
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => openBrand(b().domain ?? b().query)} aria-label={`Open audit for ${name()}`}>
              Audit <ArrowRight />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** New and stopped ads for one brand, read from saved results (0 credits). Cards open the shared ad drawer. */
function WhatsNewPanel(props: { brand: BrandListEntry; demo: boolean; onClose: () => void }): JSX.Element {
  const [days, setDays] = createSignal(7);
  const [data, setData] = createSignal<BrandChanges | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);
  const columnCount = useColumnCount();
  const name = () => props.brand.display_name ?? props.brand.query;
  let ref: HTMLDivElement | undefined;
  let seq = 0;

  createEffect(
    on(days, async (d) => {
      const mine = ++seq;
      setLoading(true);
      setError(null);
      try {
        const res = await apiGet<BrandChanges>(`/api/brands/${encodeURIComponent(props.brand.id)}/changes?days=${d}&demo=${props.demo ? 1 : 0}`);
        if (mine !== seq) return;
        setData(res);
        const brandName = res.brand.name;
        const demo = res.mode === 'demo';
        setBrowseAds([...res.new_ads, ...res.stopped_ads].map((ad) => ({ ad: asCardAd(ad), brand: brandName, demo })));
      } catch (err) {
        if (mine !== seq) return;
        setData(null);
        setError(err instanceof Error ? err.message : 'Changes are unavailable right now.');
      } finally {
        if (mine === seq) setLoading(false);
      }
    }),
  );
  onMount(() => ref?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  onCleanup(() => {
    seq++; // a response still in flight must not register this (closed) panel's ads for the drawer
    setBrowseAds([]);
  });

  const columns = (ads: AdWithAnalysis[]) => {
    const n = columnCount();
    const cols: AdWithAnalysis[][] = Array.from({ length: n }, () => []);
    ads.forEach((ad, i) => cols[i % n]!.push(ad));
    return cols;
  };
  const checked = () => agoLabel(data()?.last_refreshed_at ?? props.brand.last_refreshed_at);

  return (
    <div ref={ref} class="mt-6 scroll-mt-6" data-name={`What's new · ${props.brand.id}`}>
      <Card>
        <CardContent class="p-5 sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex min-w-0 items-start gap-3">
              <SiteIcon domain={props.brand.domain ?? props.brand.id} name={name()} size={36} />
              <div class="min-w-0">
                <h2 class="text-h2 font-bold">What's new at {name()}</h2>
                <p class="mt-0.5 text-small text-ink-quiet">
                  Last {days()} days · from saved results, 0 credits
                  {props.brand.tracked ? (checked() ? ` · checked ${checked()}` : ' · first check pending') : ' · not tracked'}
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <div class="flex rounded-md border border-line-strong p-0.5" role="group" aria-label="Time window">
                <For each={[7, 30]}>
                  {(d) => (
                    <button
                      type="button"
                      class={cn('h-7 rounded-sm px-2.5 text-small font-semibold transition-colors', days() === d ? 'bg-ink text-white' : 'text-ink-quiet hover:text-ink')}
                      aria-pressed={days() === d}
                      onClick={() => setDays(d)}
                    >
                      {d} days
                    </button>
                  )}
                </For>
              </div>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close what's new" onClick={() => props.onClose()}>
                <XIcon />
              </Button>
            </div>
          </div>

          <Show when={error()}>
            <p class="mt-4 rounded-md border border-warn bg-warn-soft px-4 py-3 text-small text-warn-ink" role="status">{error()}</p>
          </Show>

          <Show
            when={!loading() && data()}
            fallback={
              <Show when={loading()}>
                <div class="mt-5 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading changes">
                  <For each={Array.from({ length: columnCount() }, (_, i) => i)}>{(i) => <SkeletonCard tall={i % 2 === 1} />}</For>
                </div>
              </Show>
            }
          >
            {(d) => (
              <>
                <h3 class="mt-5 text-small font-semibold text-ink-quiet" data-name="New ads heading">
                  New ads · {d().new_total}
                </h3>
                <Show
                  when={d().new_ads.length > 0}
                  fallback={
                    <p class="mt-2 text-body text-ink-quiet">
                      {props.brand.tracked
                        ? `No new ads in the last ${days()} days.`
                        : `No new ads since the last audit. Track ${name()} to re-check it automatically.`}
                    </p>
                  }
                >
                  <section class="mt-3 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="New ads">
                    <For each={columns(d().new_ads)}>
                      {(col) => (
                        <div class="min-w-0">
                          <For each={col}>
                            {(ad) => (
                              <div class="min-w-0">
                                <div class="mb-1.5 font-mono text-micro text-ink-faint">First seen {agoLabel(ad.first_seen_at) ?? 'recently'}</div>
                                <AdCard ad={asCardAd(ad)} brandName={d().brand.name} demo={d().mode === 'demo'} />
                              </div>
                            )}
                          </For>
                        </div>
                      )}
                    </For>
                  </section>
                </Show>
                <Show when={d().stopped_ads.length > 0}>
                  <h3 class="mt-2 text-small font-semibold text-ink-quiet" data-name="Stopped ads heading">
                    Stopped · {d().stopped_total}
                  </h3>
                  <section class="mt-3 grid grid-cols-1 items-start gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Stopped ads">
                    <For each={columns(d().stopped_ads)}>
                      {(col) => (
                        <div class="min-w-0">
                          <For each={col}>
                            {(ad) => (
                              <div class="min-w-0">
                                <div class="mb-1.5 font-mono text-micro text-ink-faint">Stopped {agoLabel(ad.ended_at) ?? 'recently'}</div>
                                <AdCard ad={asCardAd(ad)} brandName={d().brand.name} demo={d().mode === 'demo'} />
                              </div>
                            )}
                          </For>
                        </div>
                      )}
                    </For>
                  </section>
                </Show>
              </>
            )}
          </Show>
        </CardContent>
      </Card>
    </div>
  );
}

/** Saved ads carry no in-run analysis state: mark unanalyzed ones settled so a running audit elsewhere never shows "Analyzing…". */
function asCardAd(ad: AdWithAnalysis): AdWithAnalysis {
  return ad.analysis || ad.analysis_state ? ad : { ...ad, analysis_state: 'skipped' };
}
