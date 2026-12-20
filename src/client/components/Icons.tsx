import { Show, type JSX } from 'solid-js';
import type { Platform } from '../../shared/types';

type IconProps = { size?: number; class?: string };

/**
 * Official platform marks, in their brand colours (logos are exempt from the UI palette):
 * Meta — blue loop (#0081FB) · Google — four-colour G · TikTok — cyan/red/black note · LinkedIn — blue "in" tile.
 */
const META_PATH = 'M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z';
const TIKTOK_PATH = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
const LINKEDIN_IN_PATH = 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z';

export function PlatformIcon(props: { platform: Platform; size?: number; class?: string }): JSX.Element {
  const s = props.size ?? 13;
  return (
    <span class={`inline-flex flex-none items-center justify-center ${props.class ?? ''}`} style={{ width: `${s}px`, height: `${s}px` }} aria-hidden="true">
      <Show when={props.platform === 'meta'}>
        <svg width={s} height={s} viewBox="0 0 24 24">
          <path fill="#0081FB" d={META_PATH} />
        </svg>
      </Show>
      <Show when={props.platform === 'google'}>
        <svg width={s} height={s} viewBox="0 0 24 24">
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
          <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
        </svg>
      </Show>
      <Show when={props.platform === 'tiktok'}>
        <svg width={s} height={s} viewBox="-1.2 -1.2 26.4 26.4">
          <path fill="#25F4EE" d={TIKTOK_PATH} transform="translate(-0.8 -0.8)" />
          <path fill="#FE2C55" d={TIKTOK_PATH} transform="translate(0.8 0.8)" />
          <path fill="#010101" d={TIKTOK_PATH} />
        </svg>
      </Show>
      <Show when={props.platform === 'linkedin'}>
        <svg width={s} height={s} viewBox="0 0 24 24">
          <rect width="24" height="24" rx="4.5" fill="#0A66C2" />
          <path fill="#fff" d={LINKEDIN_IN_PATH} />
        </svg>
      </Show>
    </span>
  );
}

export function Logo(props: { size?: number }): JSX.Element {
  const s = props.size ?? 28;
  return (
    <svg width={s} height={s} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#121316" />
      <circle cx="12.5" cy="12.5" r="5.4" stroke="#fff" stroke-width="2" fill="none" />
      <path d="M16.6 16.6L21 21" stroke="#fff" stroke-width="2" stroke-linecap="round" />
      <path d="M9.6 12.5h5.8" stroke="#2447FF" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

export function SearchIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 16 16" fill="none" class={props.class} aria-hidden="true">
      <circle cx="7" cy="7" r="4.6" stroke="currentColor" stroke-width="1.6" />
      <path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

export function GlobeIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 16 16" fill="none" class={props.class} aria-hidden="true">
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.4" />
      <path d="M1.8 8h12.4M8 1.8c1.7 1.7 2.5 3.8 2.5 6.2S9.7 12.5 8 14.2C6.3 12.5 5.5 10.4 5.5 8S6.3 3.5 8 1.8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
    </svg>
  );
}

export function ArrowRight(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function Bolt(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 18 18" fill="none" class={props.class} aria-hidden="true">
      <path d="M10 1.5L3.5 10h4.2L7 16.5 14.5 8h-4.2L10 1.5z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" />
    </svg>
  );
}

export function CopyIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 14} height={props.size ?? 14} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <rect x="5" y="5" width="7" height="7" rx="1.6" stroke="currentColor" stroke-width="1.4" />
      <path d="M9 5V3.6A1.6 1.6 0 007.4 2H3.6A1.6 1.6 0 002 3.6v3.8A1.6 1.6 0 003.6 9H5" stroke="currentColor" stroke-width="1.4" />
    </svg>
  );
}

export function DownloadIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 14} height={props.size ?? 14} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <path d="M7 1.8v7.4M4 6.4l3 3 3-3M2.2 11.6h9.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function ExternalIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 12} height={props.size ?? 12} viewBox="0 0 12 12" fill="none" class={props.class} aria-hidden="true">
      <path d="M3.5 8.5l5-5M4.5 3.5h4v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function XIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 14} height={props.size ?? 14} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

export function PlayIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 12} height={props.size ?? 12} viewBox="0 0 14 14" fill="currentColor" class={props.class} aria-hidden="true">
      <path d="M4 2.2v9.6L12 7z" />
    </svg>
  );
}

export function CheckIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 13} height={props.size ?? 13} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <path d="M2.5 7.4l3 3 6-6.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function WarnIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 16 16" fill="none" class={props.class} aria-hidden="true">
      <path d="M8 2.2l6 10.6H2L8 2.2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M8 6.6v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="8" cy="11.6" r=".8" fill="currentColor" />
    </svg>
  );
}

export function InfoIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 16 16" fill="none" class={props.class} aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" />
      <path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="8" cy="5" r=".9" fill="currentColor" />
    </svg>
  );
}

export function BookmarkIcon(props: IconProps & { filled?: boolean }): JSX.Element {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={props.size ?? 14} height={props.size ?? 14} fill={props.filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class={props.class} aria-hidden="true">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function PlusIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 12} height={props.size ?? 12} viewBox="0 0 12 12" fill="none" class={props.class} aria-hidden="true">
      <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

export function ChevronDown(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 10} height={props.size ?? 10} viewBox="0 0 10 10" fill="none" class={props.class} aria-hidden="true">
      <path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function Spinner(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 16 16" fill="none" class={`xr-spin ${props.class ?? ''}`} aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-opacity=".25" stroke-width="2" />
      <path d="M8 2a6 6 0 016 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

export function GithubIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 16 16" fill="currentColor" class={props.class} aria-hidden="true">
      <path d="M8 .8a7.2 7.2 0 00-2.3 14c.4.1.5-.2.5-.4v-1.3c-2 .4-2.4-.9-2.4-.9-.4-.9-.9-1.1-.9-1.1-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.2 1.9.9 2.3.7.1-.5.3-.9.5-1.1-1.6-.2-3.3-.8-3.3-3.6 0-.8.3-1.4.8-1.9-.1-.2-.3-.9.1-1.9 0 0 .6-.2 2 .8a6.9 6.9 0 013.6 0c1.4-1 2-.8 2-.8.4 1 .2 1.7.1 1.9.5.5.8 1.1.8 1.9 0 2.8-1.7 3.4-3.3 3.6.3.2.5.7.5 1.4v2c0 .2.1.5.5.4A7.2 7.2 0 008 .8z" />
    </svg>
  );
}

export function GridIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 18 18" fill="none" class={props.class} aria-hidden="true">
      <rect x="2" y="2.5" width="14" height="10" rx="2" stroke="currentColor" stroke-width="1.6" />
      <path d="M6 15.5h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

export function CodeIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 18 18" fill="none" class={props.class} aria-hidden="true">
      <path d="M6 3L2 9l4 6M12 3l4 6-4 6M10 2.5L8 15.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function DocIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 18 18" fill="none" class={props.class} aria-hidden="true">
      <path d="M4 2.5h7l3 3v10H4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
      <path d="M7 9h4M7 12h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
}

export function ShieldIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 16 16" fill="none" class={props.class} aria-hidden="true">
      <path d="M8 2l5 2v3.6c0 3-2.1 5.4-5 6.4-2.9-1-5-3.4-5-6.4V4l5-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M5.6 8l1.7 1.7L10.6 6.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

export function RefreshIcon(props: IconProps): JSX.Element {
  return (
    <svg width={props.size ?? 14} height={props.size ?? 14} viewBox="0 0 14 14" fill="none" class={props.class} aria-hidden="true">
      <path d="M11.6 5.2A5 5 0 002.5 4.4M2.4 8.8a5 5 0 009.1.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <path d="M2.2 1.8v2.8H5M11.8 12.2V9.4H9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/** Track toggle: outline bell, filled when the brand is tracked. */
export function BellIcon(props: IconProps & { filled?: boolean }): JSX.Element {
  return (
    <svg width={props.size ?? 15} height={props.size ?? 15} viewBox="0 0 16 16" fill={props.filled ? 'currentColor' : 'none'} class={props.class} aria-hidden="true">
      <path d="M8 2.2a4 4 0 00-4 4v2.4L2.8 10.9h10.4L12 8.6V6.2a4 4 0 00-4-4z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M6.4 12.9a1.7 1.7 0 003.2 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none" />
    </svg>
  );
}
