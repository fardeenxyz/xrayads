import { Match, Show, Switch, createSignal, type JSX } from 'solid-js';
import type { AdWithAnalysis } from '../../shared/types';
import { normalizeDomain } from '../../shared/format';
import { creativeImageUrl, displayUrl, isSearchTextAd, posterFontSize, posterHeadline, posterTheme } from '../lib/creative';
import { cn } from '../lib/utils';
import { DocIcon, PlayIcon } from './Icons';
import { SiteIcon } from './SiteIcon';
import { Badge } from './ui/badge';

type PreviewSize = 'card' | 'drawer';

/** The landing page's hostname, for the advertiser row ("www.fireworks.ai/get" → fireworks.ai). */
function landingDomain(ad: AdWithAnalysis): string {
  return normalizeDomain(ad.landing_url ?? '') ?? '';
}

/**
 * Google's detail text is OCR of the preview image ("Open Source Al . Tuned …"). Tidy the spacing OCR adds around
 * punctuation and split off the headline; nothing is invented.
 */
function ocrParts(ad: AdWithAnalysis): { headline: string | null; description: string | null } {
  const tidy = (s: string) => s.replace(/\s+([.,!?:;])/g, '$1').replace(/\s+/g, ' ').trim();
  const headline = ad.headline ? tidy(ad.headline) : null;
  let description = ad.copy ? tidy(ad.copy) : '';
  if (headline && description.includes(headline)) description = description.slice(description.indexOf(headline) + headline.length).trim();
  return { headline, description: description || null };
}

/**
 * What an ad actually looks like — never an invented creative (design.md §7 "Creative preview"):
 *  - Google Search text ads: Google's own rendered preview, uncropped on white.
 *  - Image, video and carousel ads: the real still at its natural aspect ratio (capped, never stretched).
 *  - No usable image: the ad's own text in a plain feed layout, with the missing media called out.
 *  - No image and no text either: one compact "no preview" row (`NoPreview`), never a full-height empty post.
 */
export function CreativePreview(props: { ad: AdWithAnalysis; brandName?: string; size: PreviewSize; demo?: boolean }): JSX.Element {
  // Track the failing URL (not a boolean) so a broken creative doesn't blank the next ad shown in the same slot.
  const [failed, setFailed] = createSignal<string | null>(null);
  const [loaded, setLoaded] = createSignal<string | null>(null);
  const src = () => {
    const url = creativeImageUrl(props.ad);
    return url && url !== failed() ? url : null;
  };
  const advertiser = () => props.ad.advertiser || props.brandName || 'Advertiser';

  return (
    <Switch fallback={<TextPreview ad={props.ad} advertiser={advertiser()} size={props.size} />}>
      <Match when={isSearchTextAd(props.ad) && src()}>
        {(url) => (
          <div class={cn('bg-surface', props.size === 'card' ? 'px-4 pb-3 pt-1' : 'rounded-lg border border-line p-4')} data-name="Search ad preview">
            <img
              src={url()}
              alt={`Google search ad from ${advertiser()}`}
              loading="lazy"
              class={cn('block h-auto max-w-full', props.size === 'drawer' && 'w-full', loaded() !== url() && 'min-h-24 w-full bg-sunken')}
              onLoad={() => setLoaded(url())}
              onError={() => setFailed(url())}
            />
          </div>
        )}
      </Match>
      <Match when={isSearchTextAd(props.ad) && !props.demo}>
        <SearchTextFallback ad={props.ad} advertiser={advertiser()} size={props.size} />
      </Match>
      <Match when={props.demo && !src()}>
        <DemoPoster ad={props.ad} brandName={props.brandName} size={props.size} />
      </Match>
      <Match when={src()}>
        {(url) => (
          <div
            class={cn(
              'relative overflow-hidden bg-sunken',
              props.size === 'drawer' && 'rounded-lg',
              loaded() !== url() && 'min-h-48',
            )}
            data-name="Creative preview"
          >
            <img
              src={url()}
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
              // Drawer: the whole creative at the drawer's width, natural height (the drawer body scrolls).
              class={cn('block h-auto w-full', props.size === 'card' && 'max-h-120 object-cover object-top')}
              onLoad={() => setLoaded(url())}
              onError={() => setFailed(url())}
            />
            <Show when={props.ad.media_type === 'video' && props.size === 'card'}>
              {/* decorative play tile — a div, not a control: the whole card is already the button */}
              <div
                class="pointer-events-none absolute bottom-3 right-3 flex size-8 items-center justify-center rounded-md bg-surface/90 text-ink shadow-control backdrop-blur-sm"
                aria-hidden="true"
              >
                <PlayIcon size={11} />
              </div>
            </Show>
          </div>
        )}
      </Match>
    </Switch>
  );
}

/** A Search ad whose preview image isn't available: the text read from it, labelled as such, or a plain notice. */
function SearchTextFallback(props: { ad: AdWithAnalysis; advertiser: string; size: PreviewSize }): JSX.Element {
  const parts = () => ocrParts(props.ad);
  const url = () => displayUrl(props.ad.landing_url);
  const hasText = () => Boolean(parts().headline || parts().description);
  return (
    <Show when={hasText() || url()} fallback={<NoPreview ad={props.ad} size={props.size} />}>
      <div class={cn('bg-surface px-4 py-3.5', props.size === 'drawer' && 'rounded-lg border border-line')} data-name="Search ad text">
        <div class="flex items-center gap-2.5">
          <SiteIcon domain={landingDomain(props.ad)} name={props.advertiser} size={24} />
          <div class="min-w-0">
            <div class="truncate text-small font-medium text-ink">{props.advertiser}</div>
            <Show when={url()}>
              <div class="truncate font-mono text-micro text-ink-quiet">{url()}</div>
            </Show>
          </div>
        </div>
        <Show when={parts().headline}>
          <p class="mt-2.5 text-h3 font-semibold">{parts().headline}</p>
        </Show>
        <Show when={parts().description}>
          <p class={cn('mt-1 text-small text-ink-quiet', props.size === 'card' && 'line-clamp-4')}>{parts().description}</p>
        </Show>
        <p class="mt-2.5 text-small text-ink-faint">
          {hasText() ? 'Text read from the ad preview — may contain errors.' : 'Preview unavailable — open the ad record to see it.'}
        </p>
      </div>
    </Show>
  );
}

/**
 * Nothing to show: no image, no copy, no headline (common for Google video ads, which the ad library often returns
 * with dates and a format only).
 */
export function isBlankCreative(ad: AdWithAnalysis): boolean {
  return !creativeImageUrl(ad) && !(ad.copy || '').trim() && !(ad.headline || '').trim();
}

/** A bare ad: one quiet row instead of an empty feed post. In the drawer it points at the Ad Library record button. */
function NoPreview(props: { ad: AdWithAnalysis; size: PreviewSize }): JSX.Element {
  const playable = () => props.ad.media_type === 'video' && !!props.ad.media_url;
  return (
    <div
      class={cn('flex items-center gap-2.5 rounded-md bg-ground text-small text-ink-quiet', props.size === 'card' ? 'mx-4 px-3 py-2.5' : 'px-4 py-3.5')}
      data-name="No preview"
    >
      <span class="flex size-7 flex-none items-center justify-center rounded-md bg-surface text-ink-faint" aria-hidden="true">
        <Show when={props.ad.media_type === 'video'} fallback={<DocIcon size={14} />}>
          <PlayIcon size={11} />
        </Show>
      </span>
      <Show
        when={props.size === 'drawer'}
        fallback={<span class="min-w-0">{playable() ? 'No thumbnail or text — open the ad to play it' : 'No preview or text in the ad library'}</span>}
      >
        <div class="min-w-0">
          <p class="font-medium text-ink">No preview or text in the ad library</p>
          <p class="mt-0.5">
            The platform returned only this ad's dates and format
            {props.ad.ad_library_url ? ' — open the Ad Library record below to see the creative.' : '.'}
          </p>
        </div>
      </Show>
    </div>
  );
}

/** No usable image: the ad's own words in a feed-post layout, with the missing media called out plainly. */
function TextPreview(props: { ad: AdWithAnalysis; advertiser: string; size: PreviewSize }): JSX.Element {
  const hasMedia = () => props.ad.media_type === 'image' || props.ad.media_type === 'video' || props.ad.media_type === 'carousel';
  const copy = () => (props.ad.copy || '').trim();
  return (
    <Show when={copy() || (props.ad.headline || '').trim()} fallback={<NoPreview ad={props.ad} size={props.size} />}>
      <div class={cn('bg-ground px-4 py-4', props.size === 'drawer' && 'rounded-lg border border-line')} data-name="Text preview">
        <div class="flex items-center gap-2.5">
          <SiteIcon domain={landingDomain(props.ad)} name={props.advertiser} size={28} />
          <div class="min-w-0">
            <div class="truncate text-small font-semibold text-ink">{props.advertiser}</div>
            <div class="text-small text-ink-faint">Sponsored</div>
          </div>
        </div>
        <Show when={copy()}>
          <p class={cn('mt-3 whitespace-pre-line text-body', props.size === 'card' && 'line-clamp-5')}>{copy()}</p>
        </Show>
        <Show when={hasMedia()}>
          <div class="mt-3 flex items-center justify-center gap-2 rounded-md border border-dashed border-line-strong bg-surface px-3 py-5 text-small text-ink-faint">
            <Show when={props.ad.media_type === 'video'}>
              <PlayIcon size={11} />
            </Show>
            {props.ad.media_type === 'video' ? 'Video preview not available' : 'Image not available'}
          </div>
        </Show>
        <Show when={props.ad.headline || props.ad.cta}>
          <div class="mt-3 flex items-center justify-between gap-3">
            <span class="min-w-0 text-small font-semibold text-ink">{props.ad.headline}</span>
            <Show when={props.ad.cta}>
              <Badge variant="outline" class="flex-none">
                {props.ad.cta}
              </Badge>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}

/** Demo fixture artwork (fictional brands only) — see `posterTheme` in creative.ts. */
function DemoPoster(props: { ad: AdWithAnalysis; brandName?: string; size: PreviewSize }): JSX.Element {
  const theme = () => posterTheme(props.ad.id);
  const text = () => posterHeadline(props.ad);
  const aspect = () => (props.ad.media_type === 'video' ? 'aspect-4/5' : props.ad.media_type === 'text' ? 'aspect-2/1' : 'aspect-square');
  return (
    <div
      class={cn('relative flex w-full flex-col justify-between overflow-hidden p-4', aspect(), props.size === 'drawer' && 'rounded-lg')}
      style={{ background: theme().bg, color: theme().fg }}
      data-name="Demo creative"
    >
      {/* poster artwork shape (design.md §11 exemption) */}
      <div class="pointer-events-none absolute -right-6 top-[46%] size-28 rounded-full" style={{ background: theme().shape }} aria-hidden="true" />
      <span class="relative font-mono text-micro font-bold uppercase tracking-[0.14em]" style={{ color: theme().muted }}>
        {props.brandName ?? 'Sponsored'}
      </span>
      <div class={cn('relative pr-6 font-bold', posterFontSize(text()))} style={{ 'text-wrap': 'balance' }}>
        {text()}
      </div>
      <div class="relative flex items-end justify-between">
        <span class="font-mono text-micro font-semibold uppercase tracking-[0.08em]" style={{ color: theme().muted }}>
          Demo creative
        </span>
        <Show when={props.ad.media_type === 'video' && props.size === 'card'}>
          <div class="flex size-8 items-center justify-center rounded-md bg-surface/90 text-ink shadow-control" aria-hidden="true">
            <PlayIcon size={11} />
          </div>
        </Show>
      </div>
    </div>
  );
}
