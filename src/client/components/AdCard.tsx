import { Show, type JSX } from 'solid-js';
import type { AdWithAnalysis, Platform } from '../../shared/types';
import { hasReadableContent, hookText, isNewAd, NEW_AD_DAYS } from '../../shared/format';
import { PLATFORM_LABEL, PLATFORM_SHORT, creativeImageUrl, formatLabel, isSearchTextAd } from '../lib/creative';
import { filters, teardown } from '../lib/store';
import { cn } from '../lib/utils';
import { CreativePreview, isBlankCreative } from './CreativePreview';
import { PlatformIcon } from './Icons';
import { Badge } from './ui/badge';
import { Card } from './ui/card';
import { Skeleton } from './ui/skeleton';

/** Platform mark + name. `glass` sits on imagery; the default `outline` sits on a white card or panel. */
export function PlatformBadge(props: { platform: Platform; label?: string; class?: string; variant?: 'outline' | 'glass' }): JSX.Element {
  return (
    <Badge variant={props.variant ?? 'outline'} size="default" class={props.class}>
      <PlatformIcon platform={props.platform} size={12} />
      {props.label ?? PLATFORM_SHORT[props.platform]}
    </Badge>
  );
}

/** "Running N days" (green dot) or "Stopped · ran Nd". `overlay` sits on imagery; the default sits on white. */
export function LongevityBadge(props: { days: number | null; stopped?: boolean; class?: string; variant?: 'overlay' | 'soft' }): JSX.Element {
  const onImage = () => props.variant === 'overlay';
  return (
    <Show
      when={!props.stopped}
      fallback={
        <Badge variant={onImage() ? 'overlay' : 'secondary'} size="default" class={cn('font-mono', props.class)}>
          Stopped{props.days != null ? ` · ran ${props.days}d` : ''}
        </Badge>
      }
    >
      <Badge variant={onImage() ? 'overlay' : 'success'} size="default" class={cn('font-mono', props.class)}>
        <i class={cn('block size-1.5 rounded-full', onImage() ? 'bg-signal-bright' : 'bg-current')} aria-hidden="true" />
        {props.days != null ? `Running ${props.days} days` : 'Start date hidden'}
      </Badge>
    </Show>
  );
}

/** Is this ad's breakdown still coming in this run? (Results saved before analysis states existed have none.) */
export function isAnalyzing(ad: AdWithAnalysis): boolean {
  if (ad.analysis) return false;
  if (ad.analysis_state) return ad.analysis_state === 'queued' && teardown.running;
  return teardown.running;
}

/**
 * A bare ad: no preview, no text, no transcript, no landing page. Runs never break these down (the model would
 * only guess from the format), and any older saved breakdown of one is noise, so neither a hook nor "Analyzing…" shows.
 * While a run is live, an ad it queued may still gain text from enrichment (sent with the final result), so it's
 * left alone until then.
 */
export function hasNothingToRead(ad: AdWithAnalysis): boolean {
  if (teardown.mode === 'demo' || !isBlankCreative(ad) || hasReadableContent(ad)) return false;
  return !(teardown.running && (ad.analysis_state === 'queued' || ad.analysis_state === 'ready'));
}

export function AdCard(props: { ad: AdWithAnalysis; brandName?: string; demo?: boolean }): JSX.Element {
  const ad = () => props.ad;
  const bare = () => hasNothingToRead(ad());
  const isSelected = () => filters.selectedAdId() === ad().id;
  const hook = () => hookText(ad().analysis?.hook, props.brandName, ad().advertiser);
  /**
   * The line under the creative: the AI hook when there is one. Otherwise the ad's own headline or first line,
   * but only under an image — a Search preview or a text preview already shows that text.
   */
  const demo = () => props.demo ?? teardown.mode === 'demo';
  /** The text a text-only preview already shows, normalized for "is the hook just repeating it?". */
  const shownText = () => (creativeImageUrl(ad()) || demo() ? '' : `${ad().copy} ${ad().headline ?? ''}`).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const line = (): { text: string; quoted: boolean } | null => {
    if (bare()) return null;
    const h = hook();
    if (h && !shownText().includes(h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())) return { text: h, quoted: true };
    if (isSearchTextAd(ad()) || !creativeImageUrl(ad())) return null;
    const first = (ad().copy || '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('@') && !l.startsWith('#'));
    const text = ad().headline?.trim() || first;
    return text ? { text, quoted: false } : null;
  };
  const label = () => line()?.text || `${PLATFORM_LABEL[ad().platform]} ${formatLabel(ad()).toLowerCase()}`;

  return (
    <Card
      class={cn(
        'group mb-5 break-inside-avoid overflow-hidden transition duration-200 ease-snap hover:-translate-y-0.5 hover:shadow-pop',
        // The card clips the inner button's outline, so keyboard focus is drawn on the card itself.
        'has-focus-visible:ring-3 has-focus-visible:ring-accent/25',
        isSelected() && 'border-accent ring-2 ring-accent/40',
      )}
      data-name={`Ad card · ${ad().platform} · ${ad().id}`}
    >
      <button
        type="button"
        class="block w-full cursor-pointer text-left focus-visible:outline-none"
        onClick={() => filters.setSelectedAdId(ad().id)}
        aria-label={`Open ad detail: ${label()}`}
      >
        {/* header: where it runs + how long — outside the creative so it never covers it */}
        <div class="flex items-center justify-between gap-2 px-4 pb-2.5 pt-3.5">
          <span class="flex min-w-0 items-center gap-1.5">
            <PlatformBadge platform={ad().platform} />
            <Show when={isNewAd(ad())}>
              <Badge variant="info" title={`Launched in the last ${NEW_AD_DAYS} days`}>New</Badge>
            </Show>
          </span>
          <LongevityBadge days={ad().days_running} stopped={ad().status === 'stopped'} />
        </div>

        <CreativePreview ad={ad()} brandName={props.brandName} size="card" demo={demo()} />

        <div class="px-4 pb-3.5 pt-3">
          <Show when={!bare() && isAnalyzing(ad())}>
            <div class="mb-3" aria-label="Analyzing ad">
              <Skeleton class="h-3.5 w-7/8" />
              <Skeleton class="mt-2 h-3.5 w-7/12" />
              <div class="mt-2 text-small font-semibold text-accent">Analyzing…</div>
            </div>
          </Show>
          <Show when={!isAnalyzing(ad()) && line()}>
            {(l) => <p class="mb-3 line-clamp-2 text-h3 font-semibold">{l().quoted ? `“${l().text}”` : l().text}</p>}
          </Show>

          <div class="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-small text-ink-quiet">
            <span class="min-w-0 truncate">{formatLabel(ad())}</span>
            <Show when={ad().cta}>
              <span class="flex-none truncate font-semibold text-accent">{ad().cta} →</span>
            </Show>
          </div>
        </div>
      </button>
    </Card>
  );
}

/** Skeleton card shown while ads are still being fetched / analyzed. */
export function SkeletonCard(props: { tall?: boolean }): JSX.Element {
  return (
    <Card class="mb-5 break-inside-avoid overflow-hidden">
      <div class="flex justify-between px-4 pb-2.5 pt-3.5">
        <Skeleton class="h-6 w-20" />
        <Skeleton class="h-6 w-28" />
      </div>
      {/* Media placeholder is bg-sunken, so its bars use bg-line — the default sunken bar would vanish. */}
      <div class={cn('bg-sunken', props.tall ? 'h-70' : 'h-57.5')} />
      <div class="px-4 pb-4 pt-3">
        <Skeleton class="h-3.5 w-7/8" />
        <Skeleton class="mt-2 h-3.5 w-3/5" />
        <Skeleton class="mt-4 h-3 w-5/12" />
      </div>
    </Card>
  );
}

export { PLATFORM_LABEL };
