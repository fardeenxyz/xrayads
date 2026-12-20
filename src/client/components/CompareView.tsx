import { For, Match, Show, Switch, createMemo, createSignal, type JSX } from 'solid-js';
import { buildCompareMarkdown, cleanAngle, cleanHook, competitorSignals, displayNameFromInput, topAngles, type SignalCard } from '../../shared/format';
import { GAPS_PROMPT_VERSION } from '../../shared/schemas';
import type { CompareBrand, CompareResult, Platform } from '../../shared/types';
import { PLATFORM_LABEL, PLATFORM_SHORT } from '../lib/creative';
import { copyText, find, loadTeardown } from '../lib/store';
import { cn } from '../lib/utils';
import { ArrowRight, CheckIcon, ChevronDown, CopyIcon, PlatformIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button, buttonVariants } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

function isDemoNotice(text: string): boolean {
  return /^Demo (mode|fixture)/i.test(text.trim());
}

/** Several ads often share one hook; list each hook once (keeping its longest-running instance, which comes first). */
function uniqueHooks<T extends { hook: string }>(hooks: T[]): T[] {
  const seen = new Set<string>();
  return hooks.filter((h) => {
    const key = h.hook.trim().toLowerCase().replace(/[“”"'.!?]/g, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function CompareView(props: { onBack: () => void }): JSX.Element {
  const result = () => find.result as CompareResult;
  const [copied, setCopied] = createSignal(false);
  const [ideasOpen, setIdeasOpen] = createSignal(false);
  const signals = createMemo(() => competitorSignals(result().competitors));

  const legacyGaps = () => result().gaps_version !== GAPS_PROMPT_VERSION;
  const shownGaps = () => (legacyGaps() ? [] : result().gaps);
  const sampledCompetitors = () => result().competitors.filter((c) => c.teardown.ads.length > 0).length;

  const copy = async () => {
    const ok = await copyText(buildCompareMarkdown({ ...result(), gaps: shownGaps() }));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const myTitle = () => displayNameFromInput(result().my_domain);
  const realNotices = () => result().notices.filter((n) => !isDemoNotice(n));
  const showDemoLine = () => result().mode === 'demo' || result().notices.some(isDemoNotice);

  return (
    <Show when={find.result}>
      <div class="xr-fade-up">
        {/* header */}
        <div class="mt-8 flex flex-wrap items-end gap-4">
          <div class="min-w-0">
            <h1 class="text-h1 font-bold">What your competitors are running</h1>
          </div>
          <div class="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              <Show when={copied()} fallback={<><CopyIcon /> Copy report</>}>
                <CheckIcon /> Copied
              </Show>
            </Button>
            <Button variant="ghost" size="sm" onClick={props.onBack}>
              ← Edit competitors
            </Button>
          </div>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-small text-ink-quiet">
          <Badge variant="success" size="default" class="font-mono">
            <span aria-hidden="true" class="size-1.5 rounded-full bg-current" />
            {result().competitors.length} brands · {result().total_ads} active ads
          </Badge>
          <span>Running time shows what they keep paying for, not what it earns.</span>
        </div>
        <Show when={showDemoLine()}>
          <p class="mt-2 text-small text-ink-quiet">Demo data — sample brands and ads for preview. Turn Demo Mode off to fetch live results.</p>
        </Show>

        {/* notices */}
        <Show when={realNotices().length > 0 || legacyGaps()}>
          <div class="mt-4 space-y-2">
            <For each={realNotices()}>{(n) => <Alert variant="warning">{n}</Alert>}</For>
            <Show when={legacyGaps()}>
              <Alert variant="warning">
                This saved comparison was generated with an earlier prompt. Re-run Compare for fresh, sample-based ideas; the comparison matrix below is still current.
              </Alert>
            </Show>
          </div>
        </Show>

        {/* your brand */}
        <Card class="mt-5">
          <CardContent class="px-6 py-5">
            <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h2 class="text-h3 font-semibold">{myTitle()} at a glance</h2>
              <span class="font-mono text-small text-ink-faint">{result().my_domain}</span>
            </div>
            <p class="mt-1 text-small text-ink-quiet">From your homepage or description. We haven't analyzed your own ads.</p>
            <div class="mt-3.5 grid grid-cols-1 gap-6 md:grid-cols-3">
              <div>
                <div class="mb-1.5 text-small font-semibold text-ink-quiet">Product</div>
                <p class="text-body font-medium leading-snug">{result().brand_summary.product}</p>
              </div>
              <div class="md:border-l md:border-line md:pl-5">
                <div class="mb-1.5 text-small font-semibold text-ink-quiet">Target buyer</div>
                <p class="text-body font-medium leading-snug">{result().brand_summary.target_buyer}</p>
              </div>
              <div class="md:border-l md:border-line md:pl-5">
                <div class="mb-1.5 text-small font-semibold text-ink-quiet">Value prop</div>
                <p class="text-body font-medium leading-snug">{result().brand_summary.value_prop}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* where they advertise */}
        <Card class="mt-4">
          <CardContent class="flex flex-wrap items-center gap-x-5 gap-y-2 px-6 py-3.5">
            <h2 class="text-small font-semibold text-ink-quiet">Where they advertise</h2>
            <For each={signals().platformPresence}>
              {(p) => (
                <span
                  class={cn('inline-flex items-center gap-1.5 text-small', p.withAds === 0 ? 'text-ink-faint' : 'text-ink')}
                  title={`${p.withAds} of ${p.total} competitors run ads on ${PLATFORM_LABEL[p.platform]}`}
                >
                  <PlatformIcon platform={p.platform} size={14} class={p.withAds === 0 ? 'opacity-50' : undefined} />
                  <span class="font-semibold">{PLATFORM_SHORT[p.platform]}</span>
                  <span class="font-mono text-micro text-ink-quiet">
                    {p.withAds}/{p.total}
                  </span>
                </span>
              )}
            </For>
          </CardContent>
        </Card>

        {/* what competitors keep running */}
        <section class="mt-8">
          <h2 class="text-h2 font-semibold">What competitors keep running</h2>
          <p class="mt-1 text-small text-ink-quiet">
            Based on sampled competitor ads. Repetition and running time show what advertisers keep paying for — not spend, reach or sales.
          </p>
          <div class="mt-5 space-y-7">
            <SignalGroup
              title="Kept running · built to sell"
              note="Live 30+ days with a direct offer or buy-now ask. Running time shows what they keep paying for — not what it earns."
              cards={signals().selling}
              mode="sell"
            />
            <SignalGroup
              title="Kept running · likely brand building"
              note="Live 30+ days with no offer and a soft or missing call to action. May be awareness or brand work — it shows commitment, not return."
              cards={signals().brand}
              mode="brand"
            />
            <SignalGroup
              title="Doubling down"
              note="Several live variants of one message — they keep making new versions of the same pitch."
              cards={signals().doublingDown}
              mode="variants"
            />
          </div>
        </section>

        {/* matrix */}
        <Card class="mt-8 overflow-hidden">
          <div class="overflow-x-auto">
            <Table style={{ 'min-width': `${196 + result().competitors.length * 230}px` }}>
              <TableHeader>
                <TableRow>
                  <TableHead class="w-49 min-w-49 bg-ground px-5 py-4 align-bottom">Competitor</TableHead>
                  <For each={result().competitors}>
                    {(c) => <BrandHeader brand={c} />}
                  </For>
                </TableRow>
              </TableHeader>
              <TableBody>
                <MatrixRow label="Active platforms" competitors={result().competitors}>
                  {(c) => <PlatformChips brand={c} />}
                </MatrixRow>
                <MatrixRow label="Active ads" competitors={result().competitors}>
                  {(c) => <div class="font-mono text-h1 font-bold">{c.teardown.total_ads}</div>}
                </MatrixRow>
                <MatrixRow label="Longest-running ad" competitors={result().competitors}>
                  {(c) => {
                    const top = () => c.teardown.playbook.top_hooks[0];
                    return (
                      <Show when={top()} fallback={<span class="text-ink-faint">No analyzed ads</span>}>
                        <div class="font-semibold leading-snug">“{cleanHook(top()!.hook)}”</div>
                        <div class="mt-1.5 flex items-center gap-1.5 font-mono text-micro text-ink-quiet">
                          <span aria-hidden="true" class="size-1.5 rounded-full bg-signal" />
                          {top()!.days_running != null ? `${top()!.days_running} days` : 'start date hidden'} · {top()!.format}
                        </div>
                      </Show>
                    );
                  }}
                </MatrixRow>
                <MatrixRow label="Top hooks" competitors={result().competitors}>
                  {(c) => (
                    <div class="space-y-1.5">
                      <For each={uniqueHooks(c.teardown.playbook.top_hooks).slice(0, 3)}>
                        {(h, i) => (
                          <div class="flex items-baseline gap-1.5 leading-snug">
                            <span class="flex-none font-mono text-micro font-bold text-accent">{String(i() + 1).padStart(2, '0')}</span>
                            <span class="min-w-0">“{cleanHook(h.hook)}”</span>
                            <span class="flex-none whitespace-nowrap font-mono text-micro text-ink-quiet">· {h.days_running ?? '?'}d</span>
                          </div>
                        )}
                      </For>
                    </div>
                  )}
                </MatrixRow>
                <MatrixRow label="Selling angles" competitors={result().competitors}>
                  {(c) => {
                    const angles = topAngles(c.teardown, 3);
                    return (
                      <Show when={angles.length > 0} fallback={<span class="text-ink-faint">No clear angles</span>}>
                        <div class="space-y-1.5">
                          <For each={angles}>
                            {(angle, i) => (
                              <div class="flex items-baseline gap-1.5 leading-snug">
                                <span class="flex-none font-mono text-micro font-bold text-accent">{String(i() + 1).padStart(2, '0')}</span>
                                <span class="min-w-0">{angle}</span>
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    );
                  }}
                </MatrixRow>
                <MatrixRow label="Core offer" competitors={result().competitors}>
                  {(c) => <span>{c.teardown.playbook.offers[0]?.offer ?? 'No explicit offer'}</span>}
                </MatrixRow>
                <MatrixRow label="Dominant format" competitors={result().competitors}>
                  {(c) => (
                    <span class="font-mono font-semibold">
                      {c.teardown.playbook.formats[0] ? `${c.teardown.playbook.formats[0]!.format} ${c.teardown.playbook.formats[0]!.share}%` : '—'}
                      <span class="font-sans font-normal text-ink-quiet">
                        {c.teardown.playbook.formats[1] ? ` · ${c.teardown.playbook.formats[1]!.format} ${c.teardown.playbook.formats[1]!.share}%` : ''}
                      </span>
                    </span>
                  )}
                </MatrixRow>
                <MatrixRow label="No ads returned on" competitors={result().competitors}>
                  {(c) => {
                    const missing = () => c.teardown.platforms.filter((p) => p.ads === 0);
                    return (
                      <Show when={missing().length > 0} fallback={<span class="text-signal">Active on every platform queried</span>}>
                        <div class="flex flex-wrap gap-1.5">
                          <For each={missing()}>
                            {(p) => (
                              // Dashed + quiet = platform absent, mirroring the off platform chip; Badge has no "absent" variant.
                              <Badge variant="outline" size="default" class="border-dashed text-ink-quiet">
                                <PlatformIcon platform={p.platform as Platform} size={12} class="opacity-50" />
                                {PLATFORM_SHORT[p.platform as Platform]}
                              </Badge>
                            )}
                          </For>
                        </div>
                      </Show>
                    );
                  }}
                </MatrixRow>
              </TableBody>
            </Table>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-ground px-5 py-3.5 text-small text-ink-quiet">
            <span>Every number is a count of live ads or days running, read straight from the ad libraries.</span>
            <span class="font-mono text-micro">
              {result().competitors.length} brands · {result().total_ads} ads
            </span>
          </div>
        </Card>

        {/* angles worth testing: demoted to the bottom, collapsed by default */}
        <Collapsible open={ideasOpen()} onOpenChange={setIdeasOpen} class="mt-8 overflow-hidden rounded-lg border border-line bg-surface">
          <CollapsibleTrigger class="flex w-full cursor-pointer items-center gap-2.5 px-5 py-4 text-left transition-colors hover:bg-ground">
            <ChevronDown size={12} class={cn('flex-none text-ink-quiet transition-transform duration-150', ideasOpen() && 'rotate-180')} />
            <span class="text-h3 font-semibold">Angles worth testing</span>
            <span class="ml-auto font-mono text-micro text-ink-quiet">{shownGaps().length} hypotheses</span>
          </CollapsibleTrigger>
          <CollapsibleContent class="border-t border-line px-5 pb-5 pt-4">
            <p class="mb-3 text-small text-ink-quiet">
              Based on ads sampled from {sampledCompetitors()} competitor{sampledCompetitors() === 1 ? '' : 's'} and your brand summary. We haven't analyzed your own ads. Not seen or rarely seen in the sampled ads — treat these as hypotheses, not safe bets.
            </p>
            <Show
              when={shownGaps().length > 0}
              fallback={
                <div class="rounded-lg border border-line bg-ground px-5 py-4 text-small text-ink-quiet">
                  {legacyGaps()
                    ? 'These ideas came from an earlier prompt and are hidden. Re-run Compare to generate fresh ones; the comparison matrix above is still complete.'
                    : 'No untested ideas were produced for this run. The comparison matrix above is still complete.'}
                </div>
              }
            >
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <For each={shownGaps()}>
                  {(g, i) => (
                    <Card class="flex flex-col">
                      <CardContent class="flex flex-1 flex-col gap-2.5 px-5 pb-4 pt-5">
                        <div class="flex items-center justify-between">
                          <span class="text-small font-semibold text-accent">Angle {i() + 1}</span>
                          <Badge variant="secondary" size="default">Hypothesis</Badge>
                        </div>
                        <h3 class="text-h3 font-semibold">{g.title}</h3>
                        <p class="text-small text-ink-quiet">{g.why_open}</p>
                        <div class="mt-auto border-t border-line pt-3">
                          <span class="mb-1 block text-small font-semibold text-ink-quiet">Hook to test</span>
                          <div class="text-small font-semibold leading-snug">“{g.hook_to_test}”</div>
                          <div class="mt-2 font-mono text-micro text-ink-quiet">{g.format}</div>
                          <Show when={g.evidence}>
                            <div class="mt-2 text-small leading-snug text-ink-faint">{g.evidence}</div>
                          </Show>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </For>
              </div>
            </Show>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </Show>
  );
}

type SignalMode = 'sell' | 'brand' | 'variants';

const NO_OFFER_RE = /^(no explicit|not stated|none|n\/a|—|-)/i;
const safeHref = (url: string | null | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);

function SignalGroup(props: { title: string; note: string; cards: SignalCard[]; mode: SignalMode }): JSX.Element {
  return (
    <div>
      <h3 class="text-h3 font-semibold">{props.title}</h3>
      <p class="mt-0.5 text-small text-ink-quiet">{props.note}</p>
      <Show when={props.cards.length > 0} fallback={<p class="mt-2.5 text-small text-ink-faint">None in this sample.</p>}>
        <div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <For each={props.cards}>{(card) => <SignalCardView card={card} mode={props.mode} />}</For>
        </div>
      </Show>
    </div>
  );
}

function SignalCardView(props: { card: SignalCard; mode: SignalMode }): JSX.Element {
  const ad = () => props.card.ad;
  const b = () => props.card.brand.brand;
  const hook = () => cleanHook(ad().analysis?.hook ?? ad().headline ?? ad().copy.slice(0, 90));
  const angle = () => cleanAngle(ad().analysis?.angle);
  const title = () => hook() || angle() || ad().copy.replace(/\s+/g, ' ').trim().slice(0, 90);
  const offer = () => {
    const o = ad().analysis?.offer?.trim() ?? '';
    return o && !NO_OFFER_RE.test(o) ? o : '';
  };
  const cta = () => {
    const c = (ad().cta || ad().analysis?.cta || '').trim();
    return c && !NO_OFFER_RE.test(c) ? c : '';
  };
  const days = () => `${ad().days_running ?? '?'}d`;
  const platform = () => PLATFORM_SHORT[ad().platform];
  const evidence = () =>
    props.mode === 'variants'
      ? `${props.card.variants ?? 0} live ads · longest ${days()} · ${platform()}`
      : `${days()} · ${platform()} · ${ad().format_detail || ad().media_type}`;

  return (
    <Card class="flex flex-col">
      <CardContent class="flex flex-1 flex-col gap-2.5 px-5 pb-4 pt-4">
        <div class="flex items-center gap-2.5">
          <SiteIcon domain={b().domain ?? b().query} name={b().display_name} size={28} />
          <div class="min-w-0 flex-1">
            <div class="truncate text-small font-semibold text-ink">{b().display_name}</div>
            <div class="truncate font-mono text-micro text-ink-faint">{b().domain ?? b().query}</div>
          </div>
          <Switch>
            <Match when={props.mode === 'sell'}>
              <Badge variant="success" size="default">Built to sell</Badge>
            </Match>
            <Match when={props.mode === 'brand'}>
              <Badge variant="secondary" size="default">Brand building</Badge>
            </Match>
            <Match when={props.mode === 'variants'}>
              <Badge variant="info" size="default">{props.card.variants ?? 0} live variants</Badge>
            </Match>
          </Switch>
        </div>
        <Show when={title()}>
          <p class="line-clamp-3 font-semibold leading-snug">“{title()}”</p>
        </Show>
        <Show when={angle() && hook()}>
          <p class="text-small text-ink-quiet">{angle()}</p>
        </Show>
        <Show when={offer() || cta()}>
          <div class="space-y-0.5 text-small">
            <Show when={offer()}>
              <div>
                <span class="text-ink-quiet">Offer:</span> {offer()}
              </div>
            </Show>
            <Show when={cta()}>
              <div>
                <span class="text-ink-quiet">CTA:</span> {cta()}
              </div>
            </Show>
          </div>
        </Show>
        <div class="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <span class="font-mono text-micro text-ink-quiet">{evidence()}</span>
          <Show when={safeHref(ad().ad_library_url)}>
            {(href) => (
              <a href={href()} target="_blank" rel="noopener noreferrer" aria-label={`View ${b().display_name} ad: ${title()}`} class={buttonVariants({ variant: 'link', size: 'xs' })}>
                View ad <ArrowRight />
              </a>
            )}
          </Show>
        </div>
      </CardContent>
    </Card>
  );
}

function BrandHeader(props: { brand: CompareBrand }): JSX.Element {
  const b = () => props.brand;
  return (
    <TableHead class="min-w-57.5 border-l border-line px-5 py-4 align-bottom">
      <div class="flex items-center gap-2.5">
        <SiteIcon domain={b().brand.domain ?? b().brand.query} name={b().brand.display_name} size={34} />
        <div class="min-w-0">
          <div class="truncate text-h3 font-semibold text-ink">{b().brand.display_name}</div>
          <div class="mt-0.5 truncate font-mono text-micro text-ink-faint">{b().brand.domain ?? b().brand.query}</div>
        </div>
      </div>
      <Button variant="link" size="xs" onClick={() => loadTeardown(b().teardown)} class="mt-3">
        <span>
          View <span class="font-mono font-bold">{b().teardown.total_ads}</span> ads
        </span>
        <ArrowRight />
      </Button>
    </TableHead>
  );
}

/** Matrix cells are roomier than the dense Table default (px-3 py-2.5) so they line up with the 20px card gutter. */
function MatrixRow(props: { label: string; competitors: CompareBrand[]; children: (c: CompareBrand) => JSX.Element }): JSX.Element {
  return (
    <TableRow>
      <TableCell class="bg-ground px-5 py-3.5 align-top text-small font-semibold text-ink-quiet">{props.label}</TableCell>
      <For each={props.competitors}>
        {(c) => <TableCell class="border-l border-line px-5 py-3.5 align-top text-small">{props.children(c)}</TableCell>}
      </For>
    </TableRow>
  );
}

function PlatformChips(props: { brand: CompareBrand }): JSX.Element {
  const active = () => props.brand.teardown.platforms.filter((p) => p.ads > 0);
  return (
    <Show when={active().length > 0} fallback={<span class="text-ink-faint">No platforms returned ads</span>}>
      <div class="flex flex-wrap gap-1.5">
        <For each={active()}>
          {(p) => (
            <Badge variant="outline" size="default">
              <PlatformIcon platform={p.platform as Platform} size={12} />
              {PLATFORM_SHORT[p.platform as Platform]} <span class="font-mono font-medium text-ink-quiet">{p.ads}</span>
            </Badge>
          )}
        </For>
      </div>
    </Show>
  );
}
