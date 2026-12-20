import { Show, createSignal, type JSX } from 'solid-js';
import type { AdWithAnalysis } from '../../shared/types';
import { cleanHook } from '../../shared/format';
import { PLATFORM_SHORT, formatDate, formatLabel, isSearchTextAd, startedLabel } from '../lib/creative';
import { browseAd, copyText, filters, isAdSaved, saveAd, savedAd, savedBrandOf, selectedAd, teardown, unsaveAd } from '../lib/store';
import { hasNothingToRead, isAnalyzing } from './AdCard';
import { CreativePreview } from './CreativePreview';
import { Badge } from './ui/badge';
import { Button, buttonVariants } from './ui/button';
import { Sheet, SheetContent, SheetTitle } from './ui/sheet';
import { Card, CardContent } from './ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Bolt, BookmarkIcon, CheckIcon, CopyIcon, ExternalIcon, PlatformIcon } from './Icons';

function adMarkdown(ad: AdWithAnalysis, brandName: string): string {
  const lines: string[] = [];
  lines.push(`# ${brandName} — ${PLATFORM_SHORT[ad.platform]} ad`);
  lines.push('');
  lines.push(`- Running: ${ad.days_running != null ? `${ad.days_running} days` : 'start date hidden'}${ad.status === 'stopped' ? ' (stopped)' : ' (active)'}`);
  lines.push(`- Started: ${formatDate(ad.started_at)}`);
  lines.push(`- Format: ${ad.format_detail || ad.media_type}`);
  if (ad.headline) lines.push(`- Headline: ${ad.headline}`);
  lines.push('');
  if (ad.copy) {
    lines.push('## Ad copy');
    lines.push('');
    lines.push(ad.copy);
    lines.push('');
  }
  if (ad.analysis) {
    lines.push('## Breakdown');
    lines.push('');
    lines.push(`- **Hook:** ${cleanHook(ad.analysis.hook) || 'No clear hook'}`);
    lines.push(`- **Angle:** ${ad.analysis.angle}`);
    lines.push(`- **Emotional trigger:** ${ad.analysis.emotional_trigger}`);
    lines.push(`- **Offer:** ${ad.analysis.offer}`);
    lines.push(`- **CTA:** ${ad.analysis.cta}`);
    lines.push(`- **Landing-page promise:** ${ad.analysis.landing_page_promise}`);
    lines.push(`- **Format:** ${ad.analysis.format} (confidence: ${ad.analysis.confidence})`);
    lines.push('');
  }
  if (ad.transcript) {
    lines.push('## Video transcript');
    lines.push('');
    lines.push(ad.transcript);
    lines.push('');
  }
  if (ad.landing_url) lines.push(`Landing page: ${ad.landing_url}`);
  if (ad.ad_library_url) lines.push(`Ad library record: ${ad.ad_library_url}`);
  return lines.join('\n');
}

export function AdDrawer(): JSX.Element {
  const [copied, setCopied] = createSignal(false);
  // Track the failing URL (not a boolean) so one broken video doesn't blank the next ad's player.
  const [failedVideo, setFailedVideo] = createSignal<string | null>(null);

  const copy = async (ad: AdWithAnalysis) => {
    const ok = await copyText(adMarkdown(ad, savedBrandOf(ad.id) ?? 'Competitor'));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <Sheet open={!!selectedAd()} onOpenChange={(open) => { if (!open) filters.setSelectedAdId(null); }}>
      <SheetContent position="right" class="flex w-full max-w-[560px] flex-col gap-0 p-0">
        <SheetTitle class="sr-only">Ad detail</SheetTitle>
        <Show when={selectedAd()}>
          {(adAccessor) => {
            const ad = () => adAccessor();
            // Many ads repeat the headline as the first line of the body — show it once.
            const bodyCopy = (): string => {
              const a = ad();
              const copy = (a?.copy ?? '').trim();
              const head = (a?.headline ?? '').trim();
              if (!head || !copy.toLowerCase().startsWith(head.toLowerCase())) return copy;
              return copy.slice(head.length).replace(/^[\s.!?:—–-]+/, '').trim();
            };
            const hasVideo = () => ad().media_type === 'video' && !!ad().media_url && ad().media_url !== failedVideo();
            const fromDemo = () => browseAd(ad().id)?.demo ?? savedAd(ad().id)?.demo ?? teardown.mode === 'demo';
            /** Links from ad data are only followed when they're plain http(s). */
            const safeHref = (url: string | null | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);
            const transcriptLines = () => ad().transcript?.split('\n').filter((l) => l.trim()) ?? [];
            return (
              <>
                {/* header — pr-14 keeps the badges clear of the sheet's 34px close button */}
                <div class="flex flex-wrap items-center gap-2.5 border-b border-line px-6 py-5 pr-14">
                  <Badge variant="outline" class="font-mono">
                    <PlatformIcon platform={ad().platform} size={12} />
                    {PLATFORM_SHORT[ad().platform]}
                  </Badge>
                  <Show
                    when={ad().status !== 'stopped'}
                    fallback={<Badge variant="secondary" class="font-mono">Stopped{ad().days_running != null ? ` · ran ${ad().days_running}d` : ''}</Badge>}
                  >
                    <Badge variant="success" class="font-mono">
                      <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {ad().days_running != null ? `Running ${ad().days_running} days` : 'Start date hidden'}
                    </Badge>
                  </Show>
                  <Badge variant="secondary" class="font-mono">{formatLabel(ad())}</Badge>
                </div>

                {/* scrollable body */}
                <div class="flex-1 overflow-y-auto px-6 pb-6 pt-5">
                  <Show when={hasVideo()} fallback={<CreativePreview ad={ad()} brandName={savedBrandOf(ad().id) ?? undefined} size="drawer" demo={fromDemo()} />}>
                    {/* contain, not cover: vertical video must not be cropped behind the native controls */}
                    <video
                      controls
                      playsinline
                      preload="metadata"
                      poster={ad().thumbnail_url ?? undefined}
                      src={ad().media_url!}
                      class="h-105 w-full rounded-lg bg-ink object-contain"
                      onError={() => setFailedVideo(ad().media_url)}
                    />
                  </Show>

                  <div class="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-quiet">
                    <span>{startedLabel(ad().started_at)}</span>
                    <span class="text-line-strong">·</span>
                    <span>{ad().status === 'stopped' ? `Stopped ${formatDate(ad().ended_at)}` : 'Still active'}</span>
                    <Show when={ad().days_running != null}>
                      <span class="text-line-strong">·</span>
                      <span class="font-mono font-semibold text-ink">{ad().days_running} days running</span>
                    </Show>
                  </div>

                  {/* ad copy / breakdown / transcript */}
                  <Tabs defaultValue="copy" class="mt-6">
                    <TabsList class="grid w-full grid-cols-3">
                      <TabsTrigger value="copy">Ad copy</TabsTrigger>
                      <TabsTrigger value="breakdown">Breakdown</TabsTrigger>
                      <TabsTrigger value="transcript">Transcript</TabsTrigger>
                    </TabsList>

                    <TabsContent value="copy">
                      <Show when={ad().headline || ad().copy} fallback={<p class="text-body text-ink-quiet">This ad came back without text copy — only the creative details are available.</p>}>
                        <Show when={isSearchTextAd(ad())}>
                          <p class="mb-2.5 text-small text-ink-quiet">Read from Google's preview image — it may contain small errors.</p>
                        </Show>
                        <div class="space-y-2.5 text-body">
                          <Show when={ad().headline}>
                            <p class="font-semibold">{ad().headline}</p>
                          </Show>
                          <Show when={bodyCopy()}>
                            <p class="whitespace-pre-line">{bodyCopy()}</p>
                          </Show>
                        </div>
                      </Show>
                    </TabsContent>

                    <TabsContent value="breakdown">
                      <Show
                        when={hasNothingToRead(ad()) ? null : ad().analysis}
                        fallback={
                          <Card class="bg-ground shadow-none">
                            <CardContent class="p-5 text-body text-ink-quiet">
                              {hasNothingToRead(ad())
                                ? 'Nothing to break down — the ad library returned no copy, headline, transcript or landing page for this ad.'
                                : isAnalyzing(ad())
                                  ? 'Analyzing this ad…'
                                  : ad().analysis_state === 'failed'
                                    ? "This ad's breakdown failed in this run."
                                    : 'Not analyzed — each run breaks down a sample of ads spread across platforms, longest running first.'}
                            </CardContent>
                          </Card>
                        }
                      >
                        {(analysis) => (
                          // Flat panel on purpose (design.md §7 "Drawer & sheets"): ground fill, no card shadow.
                          <Card class="bg-ground shadow-none">
                            <CardContent class="p-5">
                              {/* The tab already says "Breakdown"; the panel only adds how sure the read is. */}
                              <div class="mb-3.5 flex items-center gap-2 text-small text-ink-quiet">
                                <Bolt size={14} class="text-accent" />
                                <span class="font-mono text-micro">{analysis().confidence} confidence</span>
                              </div>
                              <div class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                                <BreakdownItem k="Hook" v={cleanHook(analysis().hook) || 'No clear hook'} />
                                <BreakdownItem k="Angle" v={analysis().angle} />
                                <BreakdownItem k="Emotional trigger" v={analysis().emotional_trigger} />
                                <BreakdownItem k="Offer" v={analysis().offer} />
                                <BreakdownItem k="CTA" v={analysis().cta} />
                                <BreakdownItem k="Landing-page promise" v={analysis().landing_page_promise} />
                              </div>
                            </CardContent>
                          </Card>
                        )}
                      </Show>
                    </TabsContent>

                    <TabsContent value="transcript">
                      <div class="mb-2.5 flex items-baseline justify-between">
                        <span class="text-small font-semibold text-ink-quiet">Video transcript</span>
                        <span class="font-mono text-micro text-ink-quiet">{ad().transcript ? `${transcriptLines().length} lines` : 'not available'}</span>
                      </div>
                      <Show
                        when={ad().transcript}
                        fallback={
                          <p class="rounded-lg border border-line px-4 py-3 text-small text-ink-quiet">
                            {ad().media_type === 'video' ? 'No transcript was returned for this video ad.' : 'Transcripts only exist for video ads.'}
                          </p>
                        }
                      >
                        <div class="rounded-lg border border-line px-4 py-1.5">
                          {transcriptLines().map((line) => {
                            const m = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.*)$/);
                            return (
                              <div class="flex gap-3 border-t border-line py-2 text-small first:border-t-0">
                                <span class="w-9 flex-none pt-0.5 font-mono text-micro text-ink-faint">{m ? m[1] : '—'}</span>
                                <span>{m ? m[2] : line}</span>
                              </div>
                            );
                          })}
                        </div>
                      </Show>
                    </TabsContent>
                  </Tabs>
                </div>

                {/* footer actions */}
                <div class="flex flex-wrap items-center gap-2.5 border-t border-line px-6 py-4">
                  <Show when={safeHref(ad().landing_url)}>
                    {(href) => (
                    <a
                      href={href()}
                      target="_blank"
                      rel="noopener noreferrer"
                      class={buttonVariants({ variant: 'default', size: 'sm' })}
                    >
                      Open landing page <ExternalIcon />
                    </a>
                    )}
                  </Show>
                  <Show when={safeHref(ad().ad_library_url)}>
                    {(href) => (
                    <a
                      href={href()}
                      target="_blank"
                      rel="noopener noreferrer"
                      class={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      Ad Library record <ExternalIcon />
                    </a>
                    )}
                  </Show>
                  <Button
                    type="button"
                    variant={isAdSaved(ad().id) ? 'secondary' : 'outline'}
                    size="sm"
                    class="ml-auto"
                    aria-pressed={isAdSaved(ad().id)}
                    onClick={() => {
                      if (isAdSaved(ad().id)) unsaveAd(ad().id);
                      else saveAd(ad(), savedBrandOf(ad().id) ?? teardown.brand?.display_name ?? 'Competitor', fromDemo());
                    }}
                  >
                    <BookmarkIcon size={13} filled={isAdSaved(ad().id)} />
                    {isAdSaved(ad().id) ? 'Saved' : 'Save ad'}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => copy(ad())}>
                    <Show when={copied()} fallback={<><CopyIcon /> Copy teardown</>}>
                      <CheckIcon /> Copied
                    </Show>
                  </Button>
                </div>
              </>
            );
          }}
        </Show>
      </SheetContent>
    </Sheet>
  );
}

function BreakdownItem(props: { k: string; v: string }): JSX.Element {
  const parts = () => {
    // "Value — qualifier" or "Value: qualifier" splits into a bold value and a quiet qualifier.
    const idx = props.v.search(/ — |: /);
    if (idx > 0) return [props.v.slice(0, idx), props.v.slice(idx + (props.v[idx + 1] === '—' ? 3 : 2))];
    return [props.v, ''];
  };
  return (
    <div>
      <div class="mb-1 text-small font-semibold text-ink-quiet">{props.k}</div>
      <div class="border-l-2 border-accent pl-2.5 text-small font-medium">
        {parts()[0]}
        <Show when={parts()[1]}>
          <span class="mt-0.5 block font-normal text-ink-quiet">{parts()[1]}</span>
        </Show>
      </div>
    </div>
  );
}
