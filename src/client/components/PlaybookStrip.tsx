import { For, Show, type JSX } from 'solid-js';
import { cleanHook } from '../../shared/format';
import { PLATFORM_COLOR, PLATFORM_LABEL, PLATFORM_SHORT } from '../lib/creative';
import { filters, teardown } from '../lib/store';
import { Bolt, PlatformIcon } from './Icons';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Progress } from './ui/progress';
import { Skeleton } from './ui/skeleton';

export function PlaybookStrip(): JSX.Element {
  const pb = () => teardown.playbook;

  return (
    <Show
      when={pb()}
      fallback={
        <Card class="mt-6" aria-live="polite">
          <CardContent class="p-6">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-h2 font-semibold text-ink">
                {teardown.running ? 'Synthesizing the competitor playbook…' : 'Playbook unavailable'}
              </h2>
              <Show when={teardown.running}>
                <span class="flex items-center gap-2 text-small text-ink-quiet">
                  <Bolt size={14} class="text-accent" />
                  {teardown.stageMessage || 'Working…'}
                </span>
              </Show>
            </div>
            <Show when={teardown.running}>
              <div class="mt-5 grid grid-cols-1 gap-6 md:grid-cols-4">
                <For each={[0, 1, 2, 3]}>
                  {() => (
                    <div>
                      <Skeleton class="h-3 w-24" />
                      <Skeleton class="mt-4 h-3.5 w-5/6" />
                      <Skeleton class="mt-2 h-3.5 w-2/3" />
                      <Skeleton class="mt-2 h-3.5 w-3/4" />
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </CardContent>
        </Card>
      }
    >
      {(playbook) => (
        <Card class="xr-fade-up mt-6" data-name="Executive playbook">
          <CardContent class="px-7 pb-7 pt-6">
            <div class="mb-5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="text-h2 font-semibold">{playbook().headline}</h2>
              <div class="flex items-center gap-2 font-mono text-micro text-ink-quiet">
                <Bolt size={13} class="text-accent" />
                {teardown.totalAds} ads → 1 brief
              </div>
            </div>

            <Show when={playbook().summary}>
              <p class="mb-5 max-w-230 text-body leading-relaxed text-ink-quiet">{playbook().summary}</p>
            </Show>

            <div class="grid grid-cols-1 gap-7 md:grid-cols-2 xl:grid-cols-[1.05fr_1.35fr_1.1fr_0.95fr] xl:gap-8">
              {/* Platform mix */}
              <div>
                <div class="mb-3 text-small font-semibold text-ink-quiet">Platform mix</div>
                <div class="mb-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                  <For each={playbook().platform_mix}>
                    {(p) => <i class="block h-full" style={{ width: `${p.share}%`, background: PLATFORM_COLOR[p.platform] }} aria-hidden="true" />}
                  </For>
                </div>
                <For each={playbook().platform_mix}>
                  {(p) => (
                    <div class="flex items-center gap-2 py-1.5 text-small font-medium">
                      <PlatformIcon platform={p.platform} size={14} />
                      <span class="min-w-0 flex-1 truncate">{PLATFORM_LABEL[p.platform]}</span>
                      <span class="flex-none whitespace-nowrap font-mono text-small font-normal text-ink-quiet">
                        {p.ads} · {p.share}%
                      </span>
                    </div>
                  )}
                </For>
                <Show when={teardown.platforms.some((p) => p.ads === 0)}>
                  <div class="mt-3 space-y-1">
                    <For each={teardown.platforms.filter((p) => p.ads === 0)}>
                      {(p) => (
                        <div class="flex items-center gap-2 text-small text-ink-faint">
                          <PlatformIcon platform={p.platform} size={13} class="opacity-40" />
                          {PLATFORM_LABEL[p.platform]} — 0 ads {p.status === 'unavailable' ? '(not available)' : ''}
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              {/* Top 3 hooks */}
              <div class="xl:border-l xl:border-line xl:pl-6">
                <div class="mb-3 text-small font-semibold text-ink-quiet">Top 3 winning hooks · longest running</div>
                <Show when={playbook().top_hooks.length > 0} fallback={<p class="text-small text-ink-quiet">No hooks could be extracted from the analyzed ads.</p>}>
                  <For each={playbook().top_hooks}>
                    {(h, i) => (
                      <div class={`flex gap-3 py-2.5 ${i() > 0 ? 'border-t border-line' : 'pb-3'}`}>
                        <span class="w-4 flex-none pt-0.5 font-mono text-micro font-semibold text-accent">{String(i() + 1).padStart(2, '0')}</span>
                        <div class="min-w-0">
                          <Button
                            variant="link"
                            class="justify-start whitespace-normal text-left text-body hover:text-accent-hover"
                            onClick={() => h.ad_id && teardown.ads.some((a) => a.id === h.ad_id) && filters.setSelectedAdId(h.ad_id)}
                          >
                            “{cleanHook(h.hook)}”
                          </Button>
                          <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-micro text-ink-quiet">
                            <span class="block size-1.5 rounded-full bg-signal" />
                            <span class="whitespace-nowrap">{h.days_running != null ? `Running ${h.days_running} days` : 'Start date hidden'}</span>
                            <span class="text-line-strong">·</span>
                            <span class="inline-flex items-center gap-1 whitespace-nowrap">
                              <PlatformIcon platform={h.platform} size={12} />
                              {PLATFORM_SHORT[h.platform]}
                            </span>
                            <span class="whitespace-nowrap">· {h.format.replace(/\s*·\s*Google$/i, '')}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </For>
                </Show>
              </div>

              {/* Core offers */}
              <div class="xl:border-l xl:border-line xl:pl-6">
                <div class="mb-3 text-small font-semibold text-ink-quiet">Core offers</div>
                <Show when={playbook().offers.length > 0} fallback={<p class="text-small text-ink-quiet">No explicit offers were found in the analyzed ads.</p>}>
                  <For each={playbook().offers.slice(0, 5)}>
                    {(o, i) => (
                      <div class={`flex items-baseline gap-3 py-2.5 text-small ${i() > 0 ? 'border-t border-line' : 'pb-3'}`}>
                        <b class="font-semibold">{o.offer}</b>
                        <Show when={o.ads > 0}>
                          <span class="ml-auto whitespace-nowrap font-mono text-micro text-ink-quiet">
                            {analyzedAds() === teardownAds() ? `${o.ads} of ${teardownAds()} ads` : `${o.ads} of ${analyzedAds()} analyzed`}
                          </span>
                        </Show>
                      </div>
                    )}
                  </For>
                </Show>
              </div>

              {/* Formats */}
              <div class="xl:border-l xl:border-line xl:pl-6">
                <div class="mb-3 text-small font-semibold text-ink-quiet">Dominant formats</div>
                <For each={playbook().formats}>
                  {(f) => (
                    <div class="mb-2 flex items-center gap-2.5 text-small font-medium">
                      <span class="w-14 flex-none">{f.format}</span>
                      <Progress value={f.share} size="sm" tone="ink" class="flex-1" aria-label={`${f.format} share`} />
                      <span class="w-9 flex-none text-right font-mono text-micro text-ink-quiet">{f.share}%</span>
                    </div>
                  )}
                </For>
                <Show when={playbook().longest_running_days != null}>
                  <div class="mt-4 rounded-md bg-signal-soft px-4 py-3">
                    <div class="text-small font-semibold text-signal">Longest-running ad</div>
                    <div class="mt-1.5 flex items-baseline gap-2">
                      <span class="font-mono text-h2 font-bold text-signal">{playbook().longest_running_days}d</span>
                      <span class="text-small text-signal">still live today</span>
                    </div>
                  </div>
                </Show>
              </div>
            </div>

            <Show when={playbook().plays.length > 0}>
              <div class="mt-7 border-t border-line pt-5">
                <div class="mb-3 text-small font-semibold text-ink-quiet">Plays worth testing</div>
                <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <For each={playbook().plays}>
                    {(play, i) => (
                      <div class="flex gap-2.5 text-small">
                        <span class="font-mono text-micro font-bold text-accent">{String(i() + 1).padStart(2, '0')}</span>
                        <span>{play}</span>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </Show>
          </CardContent>
        </Card>
      )}
    </Show>
  );
}

function teardownAds(): number {
  return teardown.totalAds || teardown.ads.length;
}

/** Offers come from AI breakdowns, so their denominator is the analyzed ads, not everything fetched. */
function analyzedAds(): number {
  return teardown.ads.filter((a) => a.analysis).length;
}
