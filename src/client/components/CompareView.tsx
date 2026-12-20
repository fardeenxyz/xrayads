import { For, Show, createSignal, type JSX } from 'solid-js';
import { buildCompareMarkdown, cleanHook, displayNameFromInput, topAngles } from '../../shared/format';
import { GAPS_PROMPT_VERSION } from '../../shared/schemas';
import type { CompareBrand, CompareResult, Platform } from '../../shared/types';
import { PLATFORM_SHORT } from '../lib/creative';
import { copyText, find, loadTeardown } from '../lib/store';
import { ArrowRight, CheckIcon, CopyIcon, PlatformIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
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
            <h1 class="text-h1 font-bold">How {myTitle()} can stand out</h1>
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
          <span>Longevity is the signal — no estimated spend or ROAS</span>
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
              <h2 class="text-h3 font-semibold">Your brand positioning</h2>
              <span class="font-mono text-small text-ink-faint">{result().my_domain}</span>
            </div>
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

        {/* gaps */}
        <section class="mt-6">
          <div class="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="text-h2 font-semibold">Angles competitors may be overlooking</h2>
            <span class="text-small text-ink-quiet">{shownGaps().length} ideas · based on competitor ads</span>
          </div>
          <p class="mb-3 text-small text-ink-quiet">
            Based on ads sampled from {sampledCompetitors()} competitor{sampledCompetitors() === 1 ? '' : 's'} and your brand summary. We haven't analyzed your own ads.
          </p>
          <Show
            when={shownGaps().length > 0}
            fallback={
              <Card>
                <CardContent class="px-5 py-4 text-ink-quiet">
                  {legacyGaps()
                    ? 'These ideas came from an earlier prompt and are hidden. Re-run Compare to generate fresh ones; the comparison matrix below is still complete.'
                    : 'No opportunity ideas were produced for this run. The comparison matrix below is still complete.'}
                </CardContent>
              </Card>
            }
          >
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              <For each={shownGaps()}>
                {(g, i) => (
                  <Card class="flex flex-col">
                    <CardContent class="flex flex-1 flex-col gap-2.5 px-5 pb-4 pt-5">
                      <div class="flex items-center justify-between">
                        <span class="text-small font-semibold text-accent">Angle {i() + 1}</span>
                        <Badge variant="success" size="default">Opportunity</Badge>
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
        </section>

        {/* matrix */}
        <Card class="mt-6 overflow-hidden">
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
                <MatrixRow label="Angles used" competitors={result().competitors}>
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
            <span>
              <b class="font-semibold text-ink">Read the matrix:</b> every number is a count of live ads or days running — both directly observable.
            </span>
            <span class="font-mono text-micro">
              {result().competitors.length} brands · {result().total_ads} ads
            </span>
          </div>
        </Card>
      </div>
    </Show>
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
