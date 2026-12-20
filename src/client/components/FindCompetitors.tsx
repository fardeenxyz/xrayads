import { For, Show, createSignal, type JSX } from 'solid-js';
import type { BrandSummary, CompetitorMatch, CompetitorSuggestion, DiscoverPreview } from '../../shared/types';
import { countryName } from '../../shared/countries';
import { displayNameFromInput } from '../../shared/format';
import { MAX_COMPETITORS, addCompetitor, app, clearRunInUrl, discoverLive, find, includedCompetitors, removeCompetitor, resetFind, runCompare, runDiscover, setCompetitorIncluded, setCompetitorProfiles, setFind, type CompetitorProgress } from '../lib/store';
import type { BrandProfiles } from '../../shared/types';
import { ProfilePicker, pickedPlatformsLabel } from './ProfilePicker';
import { cn } from '../lib/utils';
import { ArrowRight, CheckIcon, ChevronDown, ExternalIcon, PlusIcon, XIcon } from './Icons';
import { CompareView } from './CompareView';
import { SiteIcon } from './SiteIcon';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Checkbox, CheckboxControl } from './ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Progress } from './ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { TextField, TextFieldInput } from './ui/text-field';

const DEMO_OWN_DOMAINS = ['northroot.com', 'yourbrand.com', 'dailygreens.co'];

function isDemoNotice(text: string): boolean {
  return /^Demo (mode|fixture)/i.test(text.trim());
}

/** Step-3 bar colour: green when done, accent while running, red on failure, empty while queued. */
function progressTone(status: CompetitorProgress['status']): 'signal' | 'accent' | 'danger' | 'none' {
  return status === 'done' ? 'signal' : status === 'running' ? 'accent' : status === 'error' ? 'danger' : 'none';
}

const PLATFORM_LABEL: Record<string, string> = { meta: 'Meta', linkedin: 'LinkedIn', google: 'Google', tiktok: 'TikTok' };

/** "Meta · 14 active ads found · 3 phrases" — built from the evidence object, never from model text. */
function evidenceSummary(c: CompetitorSuggestion): string {
  const ev = c.evidence;
  if (c.activity === 'unverified') return "Couldn't check its ads this time";
  if (c.activity === 'none') return 'No active ads found';
  if (!ev) return c.reason;
  const parts: string[] = [];
  if (ev.platforms.length) parts.push(ev.platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(' + '));
  parts.push(`${ev.ads_found} active ad${ev.ads_found === 1 ? '' : 's'} found`);
  if (ev.phrases.length) parts.push(`${ev.phrases.length} phrase${ev.phrases.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** "United States · Checked today · 4 search phrases" */
function discoveryMeta(): string {
  const d = find.discover;
  if (!d) return '';
  const parts: string[] = [];
  parts.push(!d.country || d.country === 'ALL' ? 'All countries' : countryName(d.country));
  if (d.checked_at) {
    const then = new Date(d.checked_at);
    const sameDay = then.toDateString() === new Date().toDateString();
    parts.push(sameDay ? 'Checked today' : `Checked ${then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
  }
  if (d.phrases?.length) parts.push(`${d.phrases.length} search phrase${d.phrases.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function MatchBadge(props: { match?: CompetitorMatch | null; addedByYou?: boolean }): JSX.Element {
  if (props.addedByYou) return <span class="text-small text-ink-faint">Added by you</span>;
  const match = props.match ?? 'unclassified';
  const variant = match === 'direct' ? 'info' : match === 'reseller' ? 'warning' : match === 'adjacent' ? 'secondary' : 'outline';
  const label = match === 'direct' ? 'Direct' : match === 'reseller' ? 'Reseller' : match === 'adjacent' ? 'Adjacent' : 'Unclassified';
  return <Badge variant={variant}>{label}</Badge>;
}

/** "baseten.co" from a source URL, for the link label. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Which picker is open: adding a competitor, or pinning a listed one's profiles. */
type PickerTarget = { kind: 'add'; query: string } | { kind: 'edit'; domain: string; query: string; profiles: BrandProfiles | null };
const [pickerTarget, setPickerTarget] = createSignal<PickerTarget | null>(null);

/** One competitor row in the review table: checkbox, identity, match, evidence, longest run; expandable details. */
function ReviewRow(props: { c: CompetitorSuggestion }): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const c = props.c;
  const ev = c.evidence ?? null;
  const addedByYou = c.reason === 'Added by you';
  const included = () => !find.excluded.includes(c.domain);
  const atCap = () => !included() && includedCompetitors().length >= MAX_COMPETITORS;
  const toggle = () => {
    if (find.running || atCap()) return;
    setCompetitorIncluded(c.domain, !included());
  };
  return (
    <>
      <TableRow
        class={cn('cursor-pointer transition-colors duration-150', !included() && 'opacity-55')}
        onClick={toggle}
        data-name="Competitor row"
      >
        <TableCell class="w-10 pr-0" onClick={(e: MouseEvent) => e.stopPropagation()}>
          <Checkbox
            checked={included()}
            onChange={(on: boolean) => setCompetitorIncluded(c.domain, on)}
            disabled={atCap() || find.running}
            aria-label={`Include ${c.name}`}
          >
            <CheckboxControl class="mt-0" />
          </Checkbox>
        </TableCell>
        <TableCell>
          <div class="flex items-center gap-3">
            {/* An advertiser with no website link has an internal key, not a domain: initials, no favicon lookup. */}
            <SiteIcon domain={ev && !ev.domain_known ? '' : c.domain} name={c.name} size={32} />
            <div class="min-w-0">
              <span class="block truncate text-body font-semibold">{c.name}</span>
              <span class="block truncate font-mono text-micro text-ink-faint">
                {ev && !ev.domain_known ? (ev.platforms[0] === 'linkedin' ? 'LinkedIn page' : 'Meta page') : c.domain}
              </span>
              <Show when={pickedPlatformsLabel(c.profiles)}>
                <span class="block truncate text-small text-accent">Exact: {pickedPlatformsLabel(c.profiles)}</span>
              </Show>
            </div>
          </div>
        </TableCell>
        <TableCell>
          <MatchBadge match={c.match} addedByYou={addedByYou} />
        </TableCell>
        <TableCell class={cn('text-small leading-snug', c.activity === 'none' || c.activity === 'unverified' ? 'text-ink-faint' : 'text-ink-quiet')}>
          {evidenceSummary(c)}
        </TableCell>
        <TableCell class="text-right font-mono text-small font-semibold text-ink">
          {ev?.longest_days != null ? `${ev.longest_days}d` : '—'}
        </TableCell>
        <TableCell class="w-36 whitespace-nowrap pr-3 text-right" onClick={(e: MouseEvent) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="xs"
            disabled={find.running}
            aria-label={`Pick exact profiles for ${c.name}`}
            onClick={() => setPickerTarget({ kind: 'edit', domain: c.domain, query: c.name, profiles: c.profiles ?? null })}
          >
            Profiles
          </Button>
          <Show
            when={addedByYou || !ev}
            fallback={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={open() ? `Hide details for ${c.name}` : `Show details for ${c.name}`}
                aria-expanded={open()}
                onClick={() => setOpen((o) => !o)}
              >
                <ChevronDown size={12} class={cn('transition-transform duration-150', open() && 'rotate-180')} />
              </Button>
            }
          >
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.name}`} onClick={() => removeCompetitor(c.domain)}>
              <XIcon />
            </Button>
          </Show>
        </TableCell>
      </TableRow>
      <Show when={open() && ev}>
        {(e) => (
          <TableRow class="bg-ground hover:bg-ground">
            <TableCell colSpan={6} class="px-4 py-4">
              <Show when={c.web}>
                {(w) => (
                  <div class="mb-3">
                    <p class="text-small text-ink">
                      {/* No cited page: the web call named it without a source we could keep — say so. */}
                      <span class="font-semibold text-ink-quiet">{w().sources.length > 0 ? 'Named on the web: ' : 'Named as a competitor (no page cited): '}</span>
                      {w().why || 'Listed as a competitor in web results.'}
                    </p>
                    <Show when={w().sources.length > 0}>
                      <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
                        <For each={w().sources}>
                          {(src) => (
                            <a href={src.url} target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-medium text-accent hover:text-accent-hover">
                              {hostOf(src.url)} <ExternalIcon size={11} />
                            </a>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                )}
              </Show>
              <Show when={e().phrases.length > 0}>
                <div class="mb-3 flex flex-wrap items-center gap-1.5">
                  <span class="mr-1 text-small font-semibold text-ink-quiet">Matched phrases</span>
                  <For each={e().phrases}>{(p) => <Badge variant="secondary">{p}</Badge>}</For>
                </div>
              </Show>
              <p class="text-small text-ink-quiet">
                <Show
                  when={c.activity !== 'none' && c.activity !== 'unverified'}
                  fallback={<>{c.activity === 'none' ? 'No active ads under its name or domain on the platforms checked.' : "The ad libraries didn't answer for this company this time."}</>}
                >
                  <b class="font-mono font-semibold text-ink">{e().ads_found}</b> active ad{e().ads_found === 1 ? '' : 's'} observed
                  <Show when={e().phrases.length > 0}>
                    {' '}· <b class="font-mono font-semibold text-ink">{e().creative_groups}</b> creative group{e().creative_groups === 1 ? '' : 's'}
                  </Show>
                </Show>
                <Show when={e().longest_started_at}>
                  {' '}· longest-running ad started{' '}
                  {new Date(e().longest_started_at!).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                </Show>
              </p>
              <Show when={e().samples.length > 0}>
                <div class="mt-3 space-y-2">
                  <For each={e().samples}>
                    {(ad) => (
                      <div class="flex items-start gap-2 text-small">
                        <Badge variant="outline" size="sm" class="mt-px flex-none">{PLATFORM_LABEL[ad.platform] ?? ad.platform}</Badge>
                        <span class="min-w-0 flex-1 text-ink">{ad.excerpt || 'No text in this ad'}</span>
                        <Show when={ad.url}>
                          <a
                            href={ad.url!}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="inline-flex flex-none items-center gap-1 font-medium text-accent hover:text-accent-hover"
                          >
                            View ad <ExternalIcon size={11} />
                          </a>
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </TableCell>
          </TableRow>
        )}
      </Show>
    </>
  );
}

function ReviewTable(props: { rows: CompetitorSuggestion[]; label: string }): JSX.Element {
  return (
    <div class="overflow-x-auto rounded-lg border border-line" data-name="Competitor review table" role="group" aria-label={props.label}>
      <Table class="min-w-[680px]">
        <TableHeader>
          <TableRow class="hover:bg-transparent">
            <TableHead class="w-10 pr-0"><span class="sr-only">Compare</span></TableHead>
            <TableHead>Advertiser</TableHead>
            <TableHead>Match</TableHead>
            <TableHead>Advertising evidence</TableHead>
            <TableHead class="whitespace-nowrap text-right">Longest running</TableHead>
            <TableHead class="w-36 pr-3"><span class="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <For each={props.rows}>{(c) => <ReviewRow c={c} />}</For>
        </TableBody>
      </Table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* While discovery runs: rows as each source answers (no spinner)      */
/* ------------------------------------------------------------------ */

/** Evidence cell for a streamed row: "Checking ads…" until its check lands, then the same wording as the final table. */
function previewEvidence(r: DiscoverPreview): string {
  if (!r.activity) return discoverLive.checking && discoverLive.web === 'done' ? 'Checking ads…' : 'Named on the web';
  if (r.activity === 'unverified') return "Couldn't check its ads this time";
  if (r.activity === 'none') return 'No active ads found';
  const ev = r.evidence;
  if (!ev) return 'Seen advertising';
  const parts: string[] = [];
  if (ev.platforms.length) parts.push(ev.platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(' + '));
  parts.push(`${ev.ads_found} active ad${ev.ads_found === 1 ? '' : 's'} found`);
  if (ev.phrases) parts.push(`${ev.phrases} phrase${ev.phrases === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** "Read your site · 10 named on the web · ads checked for 6 of 10 · searching the ad libraries…" */
function discoveryStepLine(): string {
  const l = discoverLive;
  if (!l.summary) return 'Reading your site first, then searching the web and the ad libraries';
  const parts: string[] = ['Read your site'];
  if (l.webSearch) {
    if (l.web === 'pending') parts.push('searching the web…');
    else if (l.web === 'failed') parts.push('web search unavailable');
    else parts.push(`${l.webCount} named on the web`);
    if (l.web === 'done' && l.checking && l.webCount > 0) {
      parts.push(l.checked.length < l.webCount ? `ads checked for ${l.checked.length} of ${l.webCount}` : `ads checked for all ${l.webCount}`);
    }
  }
  if (l.adSearch) {
    const n = l.rows.filter((r) => r.found_via.includes('ads')).length;
    parts.push(l.ads === 'pending' ? 'searching the ad libraries…' : `${n} advertiser${n === 1 ? '' : 's'} in the ad libraries`);
  }
  const settled = (!l.webSearch || l.web !== 'pending') && (!l.checking || l.checked.length >= l.webCount) && (!l.adSearch || l.ads === 'done');
  if (settled) parts.push('ranking the list…');
  return parts.join(' · ');
}

/** Share of discovery done: reading the site, the web search, its ad checks, the ad-library search, ranking. */
function discoveryProgress(): number {
  const l = discoverLive;
  const parts: [weight: number, done: number][] = [[2, l.summary ? 1 : 0]];
  if (l.webSearch) {
    parts.push([2, l.web === 'pending' ? 0 : 1]);
    if (l.web === 'pending' || l.checking) parts.push([3, l.checking && l.webCount > 0 ? Math.min(1, l.checked.length / l.webCount) : 0]);
  }
  if (l.adSearch) parts.push([3, l.ads === 'done' ? 1 : 0]);
  parts.push([1, 0]); // ranking: completes with the result
  const total = parts.reduce((n, [w]) => n + w, 0);
  const done = parts.reduce((n, [w, f]) => n + w * f, 0);
  return Math.max(3, Math.round((done / total) * 100));
}

function LiveRow(props: { r: DiscoverPreview }): JSX.Element {
  const r = props.r;
  const quiet = () => !r.activity || r.activity === 'none' || r.activity === 'unverified';
  return (
    <TableRow data-name="Competitor preview row">
      <TableCell class="w-10 pr-0">
        <span class="sr-only">Selectable when the list is ready</span>
      </TableCell>
      <TableCell>
        <div class="flex items-center gap-3">
          <SiteIcon domain={r.domain_known ? r.domain : ''} name={r.name} size={32} />
          <div class="min-w-0">
            <span class="block truncate text-body font-semibold">{r.name}</span>
            <span class="block truncate font-mono text-micro text-ink-faint">
              {r.domain_known ? r.domain : r.evidence?.platforms[0] === 'linkedin' ? 'LinkedIn page' : 'Meta page'}
            </span>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <MatchBadge match={r.match} />
      </TableCell>
      <TableCell class={cn('text-small leading-snug', quiet() ? 'text-ink-faint' : 'text-ink-quiet')}>{previewEvidence(r)}</TableCell>
      <TableCell class="text-right font-mono text-small font-semibold text-ink">
        {r.evidence?.longest_days != null ? `${r.evidence.longest_days}d` : '—'}
      </TableCell>
      <TableCell class="w-36 pr-3">
        <span class="sr-only">No actions yet</span>
      </TableCell>
    </TableRow>
  );
}

function LiveTable(props: { rows: DiscoverPreview[]; label: string }): JSX.Element {
  return (
    <div class="overflow-x-auto rounded-lg border border-line" data-name="Competitor preview table" role="group" aria-label={props.label}>
      <Table class="min-w-[680px]">
        <TableHeader>
          <TableRow class="hover:bg-transparent">
            <TableHead class="w-10 pr-0"><span class="sr-only">Compare</span></TableHead>
            <TableHead>Advertiser</TableHead>
            <TableHead>Match</TableHead>
            <TableHead>Advertising evidence</TableHead>
            <TableHead class="whitespace-nowrap text-right">Longest running</TableHead>
            <TableHead class="w-36 pr-3"><span class="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <For each={props.rows}>{(r) => <LiveRow r={r} />}</For>
        </TableBody>
      </Table>
    </div>
  );
}

/** Step-2 card while discovery runs: a quiet step line + thin progress bar, and rows filling in as they're found. */
function LiveCompetitorsCard(): JSX.Element {
  const primary = () => discoverLive.rows.filter((r) => r.match === 'direct');
  const secondary = () => discoverLive.rows.filter((r) => r.match !== 'direct');
  return (
    <Card class="mt-4">
      <CardContent class="px-7 py-6">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-h2 font-semibold">Competitors we found</h2>
          <Show when={discoverLive.rows.length > 0}>
            <span class="text-small text-ink-quiet">
              <b class="font-mono font-semibold text-ink">{discoverLive.rows.length}</b>{' '}
              {discoverLive.rows.length > discoverLive.maxResults ? `candidates · the best ${discoverLive.maxResults} are kept` : 'so far'}
            </span>
          </Show>
        </div>
        <div class="mt-1" aria-live="polite">
          <p class="text-small text-ink-quiet">{discoveryStepLine()}</p>
          <Progress value={discoveryProgress()} size="sm" tone="accent" aria-label="Discovery progress" class="mt-2.5" />
        </div>
        <Show when={discoverLive.phrases.length > 0}>
          <p class="mt-2 text-small text-ink-faint">
            Searching: <For each={discoverLive.phrases}>{(p, i) => <>{i() > 0 ? ' · ' : ''}<span class="text-ink-quiet">“{p}”</span></>}</For>
          </p>
        </Show>

        <Show
          when={discoverLive.rows.length > 0}
          fallback={<div class="mt-4 rounded-lg border border-line bg-ground px-4 py-5 text-small text-ink-quiet">Competitors show up here as soon as we find them.</div>}
        >
          <div class="mt-4 space-y-3">
            <Show when={primary().length > 0}>
              <LiveTable rows={primary()} label="Direct competitors found so far" />
            </Show>
            <Show when={secondary().length > 0}>
              <Collapsible>
                <CollapsibleTrigger class="inline-flex cursor-pointer items-center gap-1.5 text-small font-semibold text-ink-quiet transition-colors hover:text-ink">
                  <ChevronDown size={11} />
                  More companies in this space ({secondary().length})
                </CollapsibleTrigger>
                <CollapsibleContent class="mt-3">
                  <LiveTable rows={secondary()} label="Adjacent businesses and resellers found so far" />
                </CollapsibleContent>
              </Collapsible>
            </Show>
          </div>
        </Show>

        <div class="mt-6 flex flex-wrap items-center gap-4">
          <Button size="lg" disabled>
            Compare competitors <ArrowRight />
          </Button>
          <Button variant="link" size="xs" class="text-ink-quiet hover:text-ink" onClick={resetFind}>
            Start over
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Step-1 result: Product · Target buyer · Value prop (shown as soon as the site has been read). */
function SummaryCard(props: { summary: BrandSummary | null }): JSX.Element {
  return (
    <Card>
      <CardContent class="px-7 py-6">
        <h2 class="text-h2 font-semibold">{app.query().trim() ? `${displayNameFromInput(app.query())} at a glance` : 'Your brand at a glance'}</h2>
        <Show when={props.summary && app.query().trim()}>
          <p class="mt-1 text-small text-ink-quiet">Based on {app.query().trim()} — we match competitors to this buyer and value prop.</p>
        </Show>
        <Show when={props.summary} fallback={<p class="mt-3 text-body text-ink-quiet">Reading {app.query()}…</p>}>
          {(s) => (
            <div class="mt-4 grid grid-cols-1 gap-6 md:grid-cols-[1.25fr_1fr_1.25fr]">
              <div>
                <div class="mb-2 text-small font-semibold text-ink-quiet">Product</div>
                <p class="text-body font-medium leading-snug">{s().product}</p>
              </div>
              <div class="md:border-l md:border-line md:pl-5">
                <div class="mb-2 text-small font-semibold text-ink-quiet">Target buyer</div>
                <p class="text-body font-medium leading-snug">{s().target_buyer}</p>
              </div>
              <div class="md:border-l md:border-line md:pl-5">
                <div class="mb-2 text-small font-semibold text-ink-quiet">Value prop</div>
                <p class="text-body font-medium leading-snug">{s().value_prop}</p>
              </div>
            </div>
          )}
        </Show>
      </CardContent>
    </Card>
  );
}

export function FindCompetitors(): JSX.Element {
  const [newComp, setNewComp] = createSignal('');

  const backToConfirm = () => {
    clearRunInUrl();
    setFind({ result: null, gaps: [] });
  };

  // Adding a competitor opens the profile picker: search every ad library, pick exact profiles (or keep Automatic).
  const submitAdd = (e: Event) => {
    e.preventDefault();
    const v = newComp().trim();
    if (!v) return;
    setPickerTarget({ kind: 'add', query: v });
  };

  return (
    <>
      <Show when={find.result} fallback={<ConfirmFlow />}>
        <CompareView onBack={backToConfirm} />
      </Show>
      <ProfilePicker
        open={!!pickerTarget()}
        onOpenChange={(open) => !open && setPickerTarget(null)}
        initialQuery={pickerTarget()?.query ?? ''}
        initialProfiles={pickerTarget()?.kind === 'edit' ? (pickerTarget() as Extract<PickerTarget, { kind: 'edit' }>).profiles : null}
        title={pickerTarget()?.kind === 'edit' ? `Exact profiles for ${pickerTarget()!.query}` : 'Add a competitor'}
        confirmLabel={pickerTarget()?.kind === 'edit' ? 'Use these profiles' : 'Add competitor'}
        onConfirm={(pick) => {
          const target = pickerTarget();
          if (!target) return;
          if (target.kind === 'edit') setCompetitorProfiles(target.domain, pick.profiles);
          else {
            addCompetitor(pick.query || target.query, pick);
            setNewComp('');
          }
        }}
      />
    </>
  );

  function ConfirmFlow(): JSX.Element {
    const realNotices = () => find.notices.filter((n) => !isDemoNotice(n));
    /** Direct matches (and manual adds) first; adjacent businesses, resellers and unclassified go in the secondary section. */
    const isPrimary = (c: CompetitorSuggestion) => c.match === 'direct' || c.reason === 'Added by you';
    const primaryCompetitors = () => find.selected.filter(isPrimary);
    const secondaryCompetitors = () => find.selected.filter((c) => !isPrimary(c));
    const showDemoLine = () => app.demo() || find.discover?.mode === 'demo' || find.notices.some(isDemoNotice);
    /** Site read: the final result, or the plan streamed by a discovery still running. */
    const siteRead = () => !!find.discover || (find.discovering && !!discoverLive.summary);
    return (
      <div class="xr-fade-up">
        {/* steps */}
        <div class="mt-7 flex flex-wrap items-center gap-2.5 text-small font-medium text-ink-faint">
          <span class={`inline-flex items-center gap-2 ${siteRead() ? 'text-ink-quiet' : ''}`}>
            <span class={`flex size-5.5 items-center justify-center rounded-sm font-mono text-micro font-semibold ${siteRead() ? 'bg-signal-soft text-signal' : find.discovering ? 'bg-accent text-white' : 'bg-sunken text-ink-quiet'}`}>
              {siteRead() ? <CheckIcon size={11} /> : '1'}
            </span>
            Read your site
          </span>
          <span class="h-px w-9 bg-line-strong" />
          <span class={`inline-flex items-center gap-2 ${siteRead() ? 'text-ink' : ''}`}>
            <span class={`flex size-5.5 items-center justify-center rounded-sm font-mono text-micro font-semibold ${siteRead() ? 'bg-accent text-white' : 'bg-sunken text-ink-quiet'}`}>2</span>
            Confirm competitors
          </span>
          <span class="h-px w-9 bg-line-strong" />
          <span class={`inline-flex items-center gap-2 ${find.running || find.progress.some((p) => p.status === 'done') ? 'text-ink' : ''}`}>
            <span class={`flex size-5.5 items-center justify-center rounded-sm font-mono text-micro font-semibold ${find.running ? 'bg-accent text-white' : 'bg-sunken text-ink-quiet'}`}>3</span>
            Gap analysis
          </span>
        </div>

        <Show when={showDemoLine()}>
          <p class="mt-3 text-small text-ink-quiet">Demo data — sample brands and ads for preview. Turn Demo Mode off to fetch live results.</p>
        </Show>

        {/* error / notices */}
        <Show when={find.error}>
          <Alert variant="destructive" class="mt-4">
            <AlertDescription>{find.error}</AlertDescription>
            <Button variant="link" size="xs" onClick={resetFind}>
              Start over
            </Button>
          </Alert>
        </Show>

        <Show when={realNotices().length > 0}>
          <div class="mt-4 space-y-2">
            <For each={realNotices()}>{(n) => <Alert variant="warning">{n}</Alert>}</For>
          </div>
        </Show>

        {/* empty state: ask for domain or niche */}
        <Show when={!find.discover && !find.discovering && !find.running}>
          <Card class="mt-5">
            <CardContent class="px-7 py-8">
              <h2 class="max-w-160 text-h1 font-bold">
                Tell us your domain or describe your niche. We'll find who's outspending you.
              </h2>
              <p class="mt-3 max-w-155 text-body leading-relaxed text-ink-quiet">
                We read your homepage, look up who competes with you on the web and in the ad libraries, and check who is running ads right now. You pick who to compare.
              </p>
              {/* Sample domains are demo fixtures: only offered in Demo Mode, never as live (paid) runs. */}
              <Show when={app.demo()}>
              <div class="mt-5 flex flex-wrap items-center gap-2">
                <span class="text-small text-ink-quiet">Try:</span>
                <For each={DEMO_OWN_DOMAINS}>
                  {(d) => (
                    <Button variant="outline" size="xs" onClick={() => runDiscover(d)}>
                      {d}
                    </Button>
                  )}
                </For>
              </div>
              </Show>
              <p class="mt-4 text-small text-ink-quiet">Or type what you sell instead of a domain — for example “daily greens powder for busy professionals”.</p>
            </CardContent>
          </Card>
        </Show>

        {/* Discovering and the result share one layout: while the run works, the summary and the rows fill in as
            each source answers (streamed events); the final result then replaces them in place. */}
        <Show when={find.discover || find.discovering}>
          <div class="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div class="min-w-0">
              {/* step 1 result */}
              <SummaryCard summary={find.discover?.brand_summary ?? (find.discovering ? discoverLive.summary : null)} />

              <Show when={find.discover} fallback={<LiveCompetitorsCard />}>
              {/* step 2: advertisers found in the category (design.md §7 "Find My Competitors") — an evidence
                  table: checkbox, advertiser, match, advertising evidence, longest running. Adjacent/reseller
                  rows sit in a secondary collapsible section. */}
              <Card class="mt-4">
                <CardContent class="px-7 py-6">
                  <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 class="text-h2 font-semibold">Competitors we found</h2>
                    <span class="text-small text-ink-quiet">
                      <b class="font-mono font-semibold text-ink">{includedCompetitors().length}</b> of {find.selected.length} selected · up to {MAX_COMPETITORS}
                    </span>
                  </div>
                  <p class="mt-1 text-small text-ink-quiet">Named on the web and seen in the ad libraries, then checked for ads running now.</p>
                  <Show when={discoveryMeta()}>
                    <p class="mt-1 text-small text-ink-quiet">{discoveryMeta()}</p>
                  </Show>
                  <Show when={(find.discover?.phrases?.length ?? 0) > 0}>
                    <p class="mt-1 text-small text-ink-faint">
                      Searched: <For each={find.discover!.phrases!}>{(p, i) => <>{i() > 0 ? ' · ' : ''}<span class="text-ink-quiet">“{p}”</span></>}</For>
                    </p>
                  </Show>

                  <Show
                    when={find.selected.length > 0}
                    fallback={
                      <div class="mt-4 rounded-lg border border-line bg-ground px-4 py-5 text-small text-ink-quiet">
                        No competitors were found. Try a different country above, turn Demo Mode off for live data, or add a competitor by domain below.
                      </div>
                    }
                  >
                    <div class="mt-4 space-y-3">
                      <Show when={primaryCompetitors().length > 0}>
                        <ReviewTable rows={primaryCompetitors()} label="Direct competitors" />
                      </Show>
                      <Show when={secondaryCompetitors().length > 0}>
                        <Collapsible>
                          <CollapsibleTrigger class="inline-flex cursor-pointer items-center gap-1.5 text-small font-semibold text-ink-quiet transition-colors hover:text-ink">
                            <ChevronDown size={11} />
                            More companies in this space ({secondaryCompetitors().length})
                          </CollapsibleTrigger>
                          <CollapsibleContent class="mt-3">
                            <ReviewTable rows={secondaryCompetitors()} label="Adjacent businesses and resellers" />
                          </CollapsibleContent>
                        </Collapsible>
                      </Show>
                    </div>
                  </Show>

                  <form onSubmit={submitAdd} class="mt-4 flex items-center gap-2">
                    <TextField value={newComp()} onChange={setNewComp} class="min-w-0 flex-1">
                      <TextFieldInput placeholder="Add a competitor — brand name or domain" aria-label="Add a competitor by brand name or domain" class="h-9 text-small" />
                    </TextField>
                    <Button type="submit" variant="outline" size="sm" disabled={!newComp().trim()}>
                      <PlusIcon size={12} /> Find profiles
                    </Button>
                  </form>

                  <div class="mt-6 flex flex-wrap items-center gap-4">
                    <Button size="lg" disabled={find.running || includedCompetitors().length === 0} onClick={runCompare}>
                      <Show
                        when={find.running}
                        fallback={
                          <>
                            Compare {includedCompetitors().length} competitor{includedCompetitors().length === 1 ? '' : 's'} <ArrowRight />
                          </>
                        }
                      >
                        Comparing…
                      </Show>
                    </Button>
                    <Button variant="link" size="xs" class="text-ink-quiet hover:text-ink" onClick={resetFind} disabled={find.running}>
                      Start over
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* step 3: progress */}
              <Show when={find.running || find.progress.some((p) => p.status !== 'queued')}>
                <Card class="mt-4" aria-live="polite">
                  <CardContent class="px-7 py-6">
                    <div class="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 class="text-h2 font-semibold">
                        {find.progress.filter((p) => p.status === 'done').length} of {find.progress.length} competitor{find.progress.length === 1 ? '' : 's'} torn down
                      </h2>
                      <div class="text-small text-ink-quiet">{find.stageMessage || 'Working…'}</div>
                    </div>
                    <div class="mt-4">
                      <For each={find.progress}>
                        {(p) => (
                          <div class="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                            <span class="w-37.5 flex-none truncate text-small font-semibold">{p.name}</span>
                            <span class="hidden w-42.5 flex-none truncate font-mono text-micro text-ink-faint sm:block">{p.domain}</span>
                            <Progress
                              value={p.status === 'done' || p.status === 'error' ? 100 : p.status === 'running' ? 55 : 0}
                              size="sm"
                              tone={progressTone(p.status)}
                              aria-label={`${p.name} gap analysis progress`}
                              class="flex-1"
                            />
                            <span class="flex w-52.5 flex-none justify-end">
                              <Show when={p.status === 'done'}>
                                <Badge variant="success" size="default" class="font-mono">
                                  <span aria-hidden="true" class="size-1.5 rounded-full bg-current" />
                                  {p.ads} ads
                                </Badge>
                              </Show>
                              <Show when={p.status === 'running'}>
                                <Badge variant="info" size="default">
                                  <span aria-hidden="true" class="xr-pulse size-1.5 rounded-full bg-current" />
                                  running…
                                </Badge>
                              </Show>
                              <Show when={p.status === 'error'}>
                                <Badge variant="error" size="default" class="max-w-full">
                                  <span class="truncate">{p.message ?? 'failed'}</span>
                                </Badge>
                              </Show>
                              <Show when={p.status === 'queued'}>
                                <Badge variant="secondary" size="default">queued</Badge>
                              </Show>
                            </span>
                          </div>
                        )}
                      </For>
                    </div>
                  </CardContent>
                </Card>
              </Show>
              </Show>
            </div>

            {/* aside */}
            <aside class="space-y-4">
              <Card>
                <CardContent class="p-5">
                  <h3 class="text-h2 font-semibold">What you'll get</h3>
                  <div class="mt-4 space-y-3.5">
                    <AsideItem title="Side-by-side comparison" body="Platforms, ad counts, top hooks, offers and formats for each competitor." />
                    <AsideItem title="Longest-running hooks" body="The longest-running hooks from each competitor, and how many days they've been running." />
                    <AsideItem title="Angles they may be overlooking" body="Up to five ideas based on the ads sampled from these competitors, each with a hook to try." />
                    <AsideItem title="Shareable report" body="Copy the comparison report as Markdown to share or paste anywhere." />
                  </div>
                  <div class="mt-4 border-t border-line pt-3.5 text-small leading-relaxed text-ink-quiet">
                    <Show when={find.discover} fallback={<>You pick up to {MAX_COMPETITORS} once the list is ready.</>}>
                      Comparing <b class="font-semibold text-ink">{includedCompetitors().length}</b> competitor{includedCompetitors().length === 1 ? '' : 's'} across{' '}
                      <b class="font-semibold text-ink">{app.platforms().length}</b> platforms.
                    </Show>
                    <br />
                    We never estimate spend or ROAS — days running is the signal.
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent class="px-5 py-4">
                  <p class="text-small leading-relaxed text-ink-quiet">
                    <b class="font-semibold text-ink">Not sure who your competitors are?</b> Type what you sell in the search bar instead of a domain — for example “daily greens powder for busy professionals” — and we'll find them for you.
                  </p>
                </CardContent>
              </Card>
            </aside>
          </div>
        </Show>
      </div>
    );
  }
}

function AsideItem(props: { title: string; body: string }): JSX.Element {
  return (
    <div class="flex items-start gap-3">
      <span class="mt-0.5 flex size-7.5 flex-none items-center justify-center rounded-md bg-accent-soft text-accent">
        <CheckIcon size={13} />
      </span>
      <div>
        <b class="block text-small font-semibold leading-tight">{props.title}</b>
        <span class="text-small leading-snug text-ink-quiet">{props.body}</span>
      </div>
    </div>
  );
}
