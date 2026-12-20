import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from 'solid-js';
import type { BrandProfiles, Platform, ProfileMatch, ProfileRef, ProfileSearchResult } from '../../shared/types';
import { PLATFORMS } from '../../shared/types';
import { normalizeDomain } from '../../shared/format';
import { apiGet } from '../lib/api';
import { PLATFORM_SHORT, initialsOf, avatarColor } from '../lib/creative';
import { app } from '../lib/store';
import { cn } from '../lib/utils';
import { CheckIcon, ExternalIcon, PlatformIcon, SearchIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { TextField, TextFieldInput } from './ui/text-field';

/** One platform column's search: its own loading / answer / error, filled as that library answers. */
interface ColumnState {
  status: 'loading' | 'done' | 'error';
  matches: ProfileMatch[] | null;
  error: string | null;
}

/** Search as you type from this many characters (each search is one paid lookup per platform)… */
const AUTO_MIN = 3;
/** …while Search / Enter searches from two ("GE", "HP"). */
const MANUAL_MIN = 2;
/** Quiet time after the last keystroke before searching. */
const DEBOUNCE_MS = 700;

/** Trimmed, single-spaced — what the server searches (and caches by, lowercased). */
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const sameSearch = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();

export interface ProfilePick {
  /** Exactly what the user searched (the picks belong to it). */
  query: string;
  /** Brand name (what the user searched, or the picked Meta page's name). */
  name: string;
  /** The brand's website when known (typed, or the one Google lists for it). */
  domain: string | null;
  profiles: BrandProfiles;
}

/**
 * The profile picker: search every ad library for a brand, then pick its exact profile on each platform
 * (Meta page, Google advertiser, LinkedIn company, TikTok advertiser). Platforms left on "Automatic" are looked
 * up by domain or name, as before. Used to add a competitor (Find) and to pin a teardown's profiles (Audit).
 */
export function ProfilePicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialQuery: string;
  initialProfiles?: BrandProfiles | null;
  title: string;
  confirmLabel: string;
  onConfirm: (pick: ProfilePick) => void;
}): JSX.Element {
  const [query, setQuery] = createSignal('');
  /** The text the columns belong to (searching or answered); null when nothing has been searched for the current text. */
  const [searched, setSearched] = createSignal<string | null>(null);
  const [columns, setColumns] = createSignal<Partial<Record<Platform, ColumnState>>>({});
  /** Websites Google lists for the searched text (the domain fallback on confirm). */
  const [domains, setDomains] = createSignal<string[]>([]);
  /** Typing paused on a searchable text: the search fires when the debounce runs out. */
  const [waiting, setWaiting] = createSignal(false);
  const [picked, setPicked] = createSignal<BrandProfiles>({});
  const platforms = () => PLATFORMS.filter((p) => app.platforms().includes(p));
  const anyLoading = () => Object.values(columns()).some((c) => c?.status === 'loading');

  // Each search (and each reopen, and each edit that drops the shown results) gets a generation: an answer
  // for an older search is dropped. Requests already sent are not aborted — the server caches each platform's
  // answer for 24h, so a dropped answer still makes the same search free next time.
  let gen = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelTimer = () => {
    clearTimeout(timer);
    timer = undefined;
    setWaiting(false);
  };
  onCleanup(cancelTimer);

  /** Search now: one request per platform, in parallel, so each column fills as soon as its library answers. */
  const search = (q = query()) => {
    cancelTimer();
    const text = tidy(q);
    if (text.length < MANUAL_MIN) return;
    // The same search is still running: a second one would pay for the same lookups again.
    if (searched() !== null && sameSearch(searched()!, text) && anyLoading()) return;
    const mine = ++gen;
    const list = platforms();
    setSearched(text);
    setDomains([]);
    setColumns(Object.fromEntries(list.map((p) => [p, { status: 'loading', matches: null, error: null }])));
    for (const platform of list) void searchPlatform(platform, text, mine);
  };
  const searchPlatform = async (platform: Platform, text: string, mine: number) => {
    const params = new URLSearchParams({ q: text, platforms: platform, demo: app.demo() ? '1' : '0' });
    if (app.country() !== 'ALL') params.set('country', app.country());
    let next: ColumnState;
    try {
      const res = await apiGet<ProfileSearchResult>(`/api/profiles/search?${params.toString()}`);
      if (mine !== gen || !props.open) return;
      if (res.domains.length) setDomains(res.domains);
      const failed = res.errors[platform] ?? null;
      next = { status: failed ? 'error' : 'done', matches: res.results[platform] ?? (failed ? null : []), error: failed };
    } catch (err) {
      if (mine !== gen || !props.open) return;
      next = { status: 'error', matches: null, error: err instanceof Error ? err.message : 'The search failed — try again.' };
    }
    setColumns((cur) => ({ ...cur, [platform]: next }));
  };

  /**
   * Search as you type: 700ms after the last keystroke, from 3 characters, unless that text is already shown.
   * Typing a different brand drops the old results and picks at once — they belonged to the previous search.
   */
  const onQueryInput = (v: string) => {
    setQuery(v);
    const shown = searched();
    if (shown !== null && !sameSearch(shown, v)) {
      gen++;
      setSearched(null);
      setColumns({});
      setDomains([]);
      setPicked({});
    }
    cancelTimer();
    if (tidy(v).length < AUTO_MIN || (searched() !== null && sameSearch(searched()!, v))) return;
    setWaiting(true);
    timer = setTimeout(() => search(), DEBOUNCE_MS);
  };

  // Each time it opens: start from the caller's text and profiles, and search right away.
  createEffect(
    on(
      () => props.open,
      (open) => {
        gen++;
        cancelTimer();
        if (!open) return;
        setQuery(props.initialQuery);
        setPicked({ ...(props.initialProfiles ?? {}) });
        setSearched(null);
        setColumns({});
        setDomains([]);
        search(props.initialQuery);
      },
    ),
  );

  const choose = (platform: Platform, ref: ProfileRef | null) =>
    setPicked((cur) => {
      const next = { ...cur };
      if (ref) next[platform] = ref;
      else delete next[platform];
      return next;
    });
  const pickedCount = () => Object.keys(picked()).length;

  const confirm = () => {
    const typed = query().trim();
    // Picks and Google's websites only count when they belong to this exact text.
    const fresh = searched() !== null && sameSearch(searched()!, typed);
    // The picked Google advertiser's own website beats the first site Google lists for the query.
    const pickedGoogle = fresh ? columns().google?.matches?.find((m) => m.id === picked().google?.id)?.domain : null;
    const domain = normalizeDomain(typed) ?? pickedGoogle ?? (fresh ? domains()[0] : null) ?? null;
    const name = normalizeDomain(typed) ? (picked().meta?.name ?? picked().google?.name ?? typed) : typed;
    props.onConfirm({ query: typed, name: name || typed, domain, profiles: fresh ? picked() : {} });
    props.onOpenChange(false);
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="max-w-3xl gap-5" data-name="Profile picker">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription class="text-small">
            Type a brand to search each ad library, then pick its exact profile on each platform. Platforms left on Automatic are looked up by domain or name.
          </DialogDescription>
        </DialogHeader>

        <form
          class="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <TextField value={query()} onChange={onQueryInput} class="min-w-0 flex-1">
            <TextFieldInput placeholder="Brand name, e.g. Baseten" aria-label="Brand name to search" autocomplete="off" spellcheck={false} />
          </TextField>
          <Button type="submit" variant="dark" disabled={tidy(query()).length < MANUAL_MIN}>
            <SearchIcon size={14} />
            Search
          </Button>
        </form>

        <div class="grid max-h-[min(52vh,520px)] grid-cols-1 gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
          <For each={platforms()}>
            {(platform) => (
              <PlatformColumn
                platform={platform}
                state={columns()[platform] ?? null}
                waiting={waiting()}
                selected={picked()[platform] ?? null}
                onChoose={(ref) => choose(platform, ref)}
              />
            )}
          </For>
        </div>

        <DialogFooter class="items-center gap-2 sm:space-x-0">
          <span class="mr-auto text-small text-ink-quiet">
            {pickedCount() === 0 ? 'Every platform on Automatic' : `${pickedCount()} exact profile${pickedCount() === 1 ? '' : 's'} picked`}
          </span>
          <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={confirm} disabled={tidy(query()).length < MANUAL_MIN}>
            {props.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One platform's matches as a single-choice list, with "Automatic" first. Fills on its own as its library answers. */
function PlatformColumn(props: {
  platform: Platform;
  state: ColumnState | null;
  /** Typing paused: a search is about to start. */
  waiting: boolean;
  selected: ProfileRef | null;
  onChoose: (ref: ProfileRef | null) => void;
}): JSX.Element {
  const label = () => PLATFORM_SHORT[props.platform];
  const loading = () => props.state?.status === 'loading' || (props.waiting && !props.state);
  const matches = () => (props.state?.status === 'done' ? (props.state.matches ?? []) : null);
  return (
    <section class="rounded-lg border border-line" aria-label={`${label()} profiles`} aria-busy={loading()} data-name={`Profiles · ${props.platform}`}>
      <header class="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
        <PlatformIcon platform={props.platform} size={14} />
        <span class="text-small font-semibold">{label()}</span>
        <Show when={matches()}>
          {(list) => <span class="ml-auto font-mono text-micro text-ink-faint">{list().length} found</span>}
        </Show>
      </header>
      <div role="radiogroup" aria-label={`${label()} profile`} class="p-1.5">
        <OptionRow selected={!props.selected} onSelect={() => props.onChoose(null)} title="Automatic" detail="Look up by domain or name" />
        <Show when={loading()}>
          <p class="px-2.5 py-2 text-small text-ink-faint">Searching…</p>
        </Show>
        <Show when={props.state?.status === 'error'}>
          <p class="px-2.5 py-2 text-small text-warn-ink">{props.state?.error}</p>
        </Show>
        <Show when={matches()?.length === 0}>
          <p class="px-2.5 py-2 text-small text-ink-faint">No {label()} profile matches this name.</p>
        </Show>
        <For each={matches() ?? []}>
          {(m) => (
            <OptionRow
              selected={props.selected?.id === m.id}
              onSelect={() => props.onChoose({ id: m.id, name: m.name })}
              title={m.name}
              detail={m.detail}
              image={m.image}
              domain={m.domain ?? null}
              verified={m.verified}
              url={m.url}
            />
          )}
        </For>
      </div>
    </section>
  );
}

function OptionRow(props: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  detail?: string | null;
  /** The profile's own picture; undefined = no picture slot (the Automatic row). */
  image?: string | null;
  /** Its website, when the platform has no picture: the site icon stands in (Google / TikTok advertisers). */
  domain?: string | null;
  verified?: boolean;
  url?: string | null;
}): JSX.Element {
  const [imgFailed, setImgFailed] = createSignal(false);
  return (
    <div class={cn('flex items-center gap-1 rounded-md transition-colors duration-150 ease-snap', props.selected ? 'bg-accent-soft' : 'hover:bg-sunken')}>
      <button type="button" role="radio" aria-checked={props.selected} onClick={props.onSelect} class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/25">
        <span class={cn('flex size-4 flex-none items-center justify-center rounded-full border', props.selected ? 'border-accent bg-accent text-white' : 'border-line-strong bg-surface')} aria-hidden="true">
          <Show when={props.selected}>
            <CheckIcon size={9} />
          </Show>
        </span>
        <Show when={props.image !== undefined}>
          <Show
            when={props.image && !imgFailed()}
            fallback={
              <Show
                when={props.domain}
                fallback={
                  <span class="flex size-7 flex-none items-center justify-center rounded-md font-mono text-micro font-bold text-white" style={{ background: avatarColor(props.title) }} aria-hidden="true">
                    {initialsOf(props.title)}
                  </span>
                }
              >
                {(domain) => <SiteIcon domain={domain()} name={props.title} size={28} />}
              </Show>
            }
          >
            <img src={props.image!} alt="" class="size-7 flex-none rounded-md object-cover" referrerpolicy="no-referrer" loading="lazy" onError={() => setImgFailed(true)} />
          </Show>
        </Show>
        <span class="min-w-0">
          <span class="flex items-center gap-1 text-small font-semibold text-ink">
            <span class="truncate">{props.title}</span>
            <Show when={props.verified}>
              <span class="flex size-3.5 flex-none items-center justify-center rounded-full bg-accent text-white" title="Verified">
                <CheckIcon size={8} />
              </span>
            </Show>
          </span>
          <Show when={props.detail}>
            <span class="block truncate text-small text-ink-quiet">{props.detail}</span>
          </Show>
        </span>
      </button>
      <Show when={props.url}>
        <a href={props.url!} target="_blank" rel="noopener noreferrer" class="flex size-8 flex-none items-center justify-center rounded-md text-ink-faint hover:text-ink" aria-label={`Open ${props.title} in the ad library`}>
          <ExternalIcon size={12} />
        </a>
      </Show>
    </div>
  );
}

/** "Meta · Google" — which platforms have a picked profile (for compact chips). */
export function pickedPlatformsLabel(profiles?: BrandProfiles | null): string {
  return PLATFORMS.filter((p) => profiles?.[p])
    .map((p) => PLATFORM_SHORT[p])
    .join(' · ');
}
