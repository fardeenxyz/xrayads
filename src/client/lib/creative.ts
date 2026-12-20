import type { Ad, MediaType, Platform } from '../../shared/types';
import { hasReadableContent } from '../../shared/format';

export const PLATFORM_COLOR: Record<Platform, string> = {
  meta: 'var(--color-meta)',
  google: 'var(--color-google)',
  tiktok: 'var(--color-tiktok)',
  linkedin: 'var(--color-linkedin)',
};

export const PLATFORM_LABEL: Record<Platform, string> = {
  meta: 'Meta',
  google: 'Google · YouTube',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
};

export const PLATFORM_SHORT: Record<Platform, string> = {
  meta: 'Meta',
  google: 'Google',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
};

/**
 * Demo fixture artwork. The demo brands are fictional, so their "creatives" are these typographic posters —
 * live ads never get one (a live ad without media shows its own text instead). Raw colors are allowed here:
 * this is illustration, not UI chrome (design.md §11).
 */
export interface PosterTheme {
  bg: string;
  fg: string;
  muted: string;
  shape: string;
}

const THEMES: PosterTheme[] = [
  { bg: 'linear-gradient(155deg,#1D241B 0%,#34432F 55%,#4C5E41 100%)', fg: '#F3EFE2', muted: 'rgba(243,239,226,.72)', shape: 'rgba(243,239,226,.14)' },
  { bg: 'linear-gradient(160deg,#D8F35A 0%,#B9E036 100%)', fg: '#11140B', muted: 'rgba(17,20,11,.7)', shape: 'rgba(17,20,11,.12)' },
  { bg: 'linear-gradient(165deg,#2B3440 0%,#51606F 100%)', fg: '#F2EFE8', muted: 'rgba(242,239,232,.72)', shape: 'rgba(242,239,232,.13)' },
  { bg: 'linear-gradient(160deg,#FBF8F1 0%,#EFE8D8 100%)', fg: '#16150F', muted: 'rgba(22,21,15,.62)', shape: 'rgba(22,21,15,.08)' },
  { bg: 'linear-gradient(160deg,#0E2540 0%,#1B416F 100%)', fg: '#EAF1FA', muted: 'rgba(234,241,250,.72)', shape: 'rgba(234,241,250,.13)' },
  { bg: 'linear-gradient(160deg,#123B3B 0%,#1F5C58 100%)', fg: '#EAF6F3', muted: 'rgba(234,246,243,.72)', shape: 'rgba(234,246,243,.13)' },
  { bg: 'linear-gradient(155deg,#E8D9C2 0%,#D4BC97 100%)', fg: '#231C10', muted: 'rgba(35,28,16,.64)', shape: 'rgba(35,28,16,.09)' },
];

export function posterTheme(seed: string): PosterTheme {
  return THEMES[hashString(seed) % THEMES.length]!;
}

/** Headline on a demo poster: the ad's headline or first copy line. */
export function posterHeadline(ad: Pick<Ad, 'headline' | 'copy' | 'format_detail'>): string {
  const firstLine = (ad.copy || '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('@') && !l.startsWith('#'));
  const raw = ad.headline || firstLine || ad.format_detail || 'Sponsored';
  const clean = raw.replace(/^["“]|["”]$/g, '').trim();
  return clean.length > 88 ? `${clean.slice(0, 85).trimEnd()}…` : clean;
}

export function posterFontSize(text: string): string {
  const len = text.length;
  if (len <= 26) return 'text-h1';
  if (len <= 48) return 'text-h2';
  if (len <= 70) return 'text-h3';
  return 'text-body';
}

/** Google's own rendered preview of a Search/Display ad (Ads Transparency Center). */
const GOOGLE_PREVIEW_RE = /^https:\/\/tpc\.googlesyndication\.com\/archive\/simgad\/(\d{6,24})(?:[?#].*)?$/;

/** Same-origin URL for an image the dashboard shows: Google previews go through /api/preview (ad blockers block their host). */
export function displaySrc(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const g = GOOGLE_PREVIEW_RE.exec(url);
  return g ? `/api/preview/g/${g[1]}` : url;
}

/** A Google Search text ad: Google's preview image is the ad itself. */
export function isSearchTextAd(ad: Pick<Ad, 'platform' | 'media_type'>): boolean {
  return ad.platform === 'google' && ad.media_type === 'text';
}

/** "Text ad", "Video · 0:22", "Carousel · 3 cards" — the platform name is shown separately, so it's dropped here. */
export function formatLabel(ad: Pick<Ad, 'format_detail' | 'media_type'>): string {
  const detail = (ad.format_detail ?? '').replace(/\s*·\s*(Google|Meta|TikTok|LinkedIn)$/i, '').trim();
  if (detail) return detail;
  switch (ad.media_type) {
    case 'video':
      return 'Video ad';
    case 'image':
      return 'Image ad';
    case 'carousel':
      return 'Carousel';
    case 'text':
      return 'Text ad';
    default:
      return 'Ad';
  }
}

/** Display hostname for a landing URL ("https://www.fireworks.ai/get" → "fireworks.ai/get"). */
export function displayUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.hostname.replace(/^www\./, '')}${path.length > 1 && path.length < 28 ? path : ''}`;
  } catch {
    return null;
  }
}

export function mediaTypeOf(formatDetail: string | null, media: MediaType): MediaType {
  if (media && media !== 'unknown') return media;
  const f = (formatDetail ?? '').toLowerCase();
  if (f.includes('video') || f.includes('pre-roll') || f.includes('in-stream')) return 'video';
  if (f.includes('carousel')) return 'carousel';
  if (f.includes('image') || f.includes('single image')) return 'image';
  if (f.includes('text')) return 'text';
  return 'unknown';
}

/** No preview image, no copy, no headline and nothing else to read: the library gave us only the ad's existence. */
export function isBlankAd(ad: Ad): boolean {
  return !creativeImageUrl(ad) && !(ad.copy || '').trim() && !(ad.headline || '').trim() && !hasReadableContent(ad);
}

/** The still image to show for a creative (same-origin for Google previews), or null when there is none. */
export function creativeImageUrl(ad: Pick<Ad, 'media_type' | 'thumbnail_url' | 'media_url'>): string | null {
  return displaySrc(ad.thumbnail_url) ?? (ad.media_type !== 'video' ? displaySrc(ad.media_url) : null);
}

export function startedLabel(iso: string | null): string {
  if (!iso) return 'Start date hidden';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Start date hidden';
  return `Started ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function relativeAge(seconds: number | null): string {
  if (seconds == null) return 'just now';
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic avatar color for a brand or domain. */
export function avatarColor(seed: string): string {
  const palette = ['#1E7A4C', '#7A5C2E', '#3F6B8A', '#8A3F4B', '#4B4F8A', '#1D6FF2', '#0F6E6E', '#7A4A1E'];
  return palette[hashString(seed) % palette.length]!;
}
