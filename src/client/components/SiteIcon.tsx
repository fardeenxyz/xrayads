import { Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { avatarColor, initialsOf } from '../lib/creative';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';

/**
 * A competitor's site icon, built on the solid-ui `Avatar` primitives (Kobalte image): the
 * colored-initials `AvatarFallback` shows until the site's favicon has loaded, then `AvatarImage`
 * takes over.
 *
 * Sources, in order (researched Dec 2026):
 *  1. Google's favicon service — `t2.gstatic.com/faviconV2` returns the site's icon (even when it is
 *     not at /favicon.ico) and answers 404 for domains that have none, which gives us a clean fallback.
 *  2. The domain's own `/favicon.ico` — a second chance for small/new sites Google hasn't indexed.
 * If both fail (or take longer than 5s) the initials tile simply stays. No API key, no third-party logo CDN.
 */
export function SiteIcon(props: { domain: string; name: string; size?: number; class?: string }): JSX.Element {
  const size = () => props.size ?? 32;
  const sources = () =>
    props.domain
      ? [
          `https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${props.domain}&size=64`,
          `https://${props.domain}/favicon.ico`,
        ]
      : [];
  const [index, setIndex] = createSignal(0);
  const [status, setStatus] = createSignal<'loading' | 'ok' | 'failed'>('loading');

  createEffect(() => {
    // Reset whenever the domain changes (list rows are keyed by domain).
    props.domain;
    setIndex(0);
    setStatus('loading');
    const timer = setTimeout(() => setStatus((s) => (s === 'loading' ? 'failed' : s)), 5000);
    onCleanup(() => clearTimeout(timer));
  });

  const advance = () => {
    if (index() + 1 < sources().length) setIndex(index() + 1);
    else setStatus('failed');
  };

  const checkSize = (el: HTMLImageElement) => {
    // Google answers unknown domains with a 16px default globe; real site icons are >= 24px.
    // Anything smaller is treated as "no icon" and falls through to the next source / the initials tile.
    if (el.naturalWidth >= 24) setStatus('ok');
    else advance();
  };

  // Kobalte's ImageImg only mounts the <img> once its preloader has succeeded, so size-check the
  // rendered element (cache hit is usually already complete; otherwise wait for its load event).
  const measure = (el: HTMLImageElement) => {
    if (el.complete && el.naturalWidth > 0) {
      checkSize(el);
      return;
    }
    const onLoad = () => {
      el.removeEventListener('load', onLoad);
      checkSize(el);
    };
    el.addEventListener('load', onLoad);
    onCleanup(() => el.removeEventListener('load', onLoad));
  };

  return (
    // Avatar's defaults supply the 12px radius, clipping and no-shrink; only the pixel size is set here.
    <Avatar
      class={props.class}
      style={{ width: `${size()}px`, height: `${size()}px` }}
      onLoadingStatusChange={(s) => {
        if (s === 'error') advance();
      }}
    >
      <AvatarFallback
        class="text-small font-bold text-white"
        style={{ background: avatarColor(props.domain || props.name) }}
        aria-hidden="true"
      >
        {initialsOf(props.name)}
      </AvatarFallback>
      <Show when={props.domain}>
        {/* rounded-md matches the Avatar's radius so the favicon tile's own border draws rounded instead of being clipped at the corners. */}
        <AvatarImage
          src={status() === 'failed' ? undefined : sources()[index()]}
          width={size()}
          height={size()}
          alt=""
          referrerpolicy="no-referrer"
          ref={measure}
          class="absolute inset-0 rounded-md border border-line bg-surface object-contain p-0.5 transition-opacity duration-150 ease-snap"
        />
      </Show>
    </Avatar>
  );
}
