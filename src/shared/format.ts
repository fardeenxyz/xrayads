import type {
  Ad,
  AdWithAnalysis,
  CompareBrand,
  CompareResult,
  DiffResult,
  MediaType,
  Platform,
  Playbook,
  PlaybookFormat,
  PlaybookHook,
  PlaybookOffer,
  PlaybookPlatformMix,
  TeardownResult,
} from './types';
import { PLATFORMS, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from './types';

export const DAY_MS = 86_400_000;

export function daysBetween(startIso: string | null, endIso: string): number | null {
  if (!startIso) return null;
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

export function computeDaysRunning(ad: Pick<Ad, 'started_at' | 'status' | 'ended_at'>, nowIso: string): number | null {
  const end = ad.status === 'stopped' && ad.ended_at ? ad.ended_at : nowIso;
  return daysBetween(ad.started_at, end);
}

export function withDaysRunning<T extends Ad>(ad: T, nowIso: string): T {
  return { ...ad, days_running: computeDaysRunning(ad, nowIso) };
}

/**
 * Platform-balanced sample: round-robin across platforms, each platform's ads active-first then longest-running,
 * so one platform with old ads can't take every slot. Slots a platform can't fill go to the others. Deterministic.
 */
export function balancedSample<T extends Ad>(ads: T[], max: number): T[] {
  if (max <= 0) return [];
  const roundRobin = (list: T[], room: number): T[] => {
    const ordered = list.slice().sort((a, b) => byLongevity(a, b) || a.id.localeCompare(b.id));
    const byPlatform = new Map<Platform, T[]>();
    for (const ad of ordered) {
      const q = byPlatform.get(ad.platform);
      if (q) q.push(ad);
      else byPlatform.set(ad.platform, [ad]);
    }
    // The platform holding the longest-running ad goes first.
    const queues = [...byPlatform.entries()].sort((a, b) => byLongevity(a[1][0]!, b[1][0]!) || a[0].localeCompare(b[0])).map(([, q]) => q);
    const out: T[] = [];
    for (let round = 0; out.length < room; round++) {
      let took = false;
      for (const q of queues) {
        if (out.length >= room) break;
        const next = q[round];
        if (!next) continue;
        out.push(next);
        took = true;
      }
      if (!took) break;
    }
    return out;
  };
  // Active ads fill the sample first (balanced); stopped ads only take slots the active ones leave.
  const active = roundRobin(ads.filter((a) => a.status === 'active'), max);
  return active.length >= max ? active : [...active, ...roundRobin(ads.filter((a) => a.status !== 'active'), max - active.length)];
}

/** Ad-library and profile links: where an ad is recorded, not where it sends people. Google reports bare hosts. */
const AD_RECORD_LINK_RE = /^(https?:\/\/)?([a-z0-9-]+\.)?(facebook\.com|fb\.com|fb\.me|instagram\.com|adstransparency\.google\.com|linkedin\.com\/ad-library|library\.tiktok\.com)/i;

/**
 * Does this ad carry anything a text model can read: copy, a headline, a transcript or a real landing page?
 * The breakdown prompt is text-only, so an ad with none of these (common for Google video ads) only gets back
 * "No clear hook" / "Not stated". Such ads are still listed, but never sent for a breakdown. A headline that is
 * only the advertiser's name (TikTok's list reports the brand there) doesn't count.
 */
export function hasReadableContent(ad: Pick<Ad, 'copy' | 'headline' | 'transcript' | 'landing_url' | 'advertiser'>): boolean {
  if (ad.copy?.trim() || ad.transcript?.trim()) return true;
  const key = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const headline = key(ad.headline);
  if (headline && !key(ad.advertiser).startsWith(headline)) return true;
  const url = ad.landing_url?.trim();
  return !!url && !AD_RECORD_LINK_RE.test(url);
}

/**
 * The analyzed sample: `balancedSample` over the ads worth a breakdown (`canAnalyze`, `hasReadableContent` by
 * default), so an ad with nothing to read never takes a slot from one that has something. The other ads only fill
 * the slots left over: listed, never analyzed.
 */
export function analyzableSample<T extends Ad>(ads: T[], max: number, canAnalyze: (ad: T) => boolean = hasReadableContent): T[] {
  const picked = balancedSample(ads.filter(canAnalyze), max);
  return picked.length >= max ? picked : [...picked, ...balancedSample(ads.filter((a) => !canAnalyze(a)), max - picked.length)];
}

/** An ad launched within this many days counts as "new" (fresh creative being tested). */
export const NEW_AD_DAYS = 14;
/**
 * Launched within the last 14 days — status-independent (an ad launched last week and paused today is still new
 * creative). Uses the exact start timestamp when known; `days_running` is a floored fallback for ads without one.
 */
export function isNewAd(ad: Pick<Ad, 'days_running' | 'started_at'>): boolean {
  const started = ad.started_at ? Date.parse(ad.started_at) : Number.NaN;
  if (Number.isFinite(started)) {
    const age = Date.now() - started;
    return age >= 0 && age <= NEW_AD_DAYS * DAY_MS;
  }
  return ad.days_running != null && ad.days_running >= 0 && ad.days_running <= NEW_AD_DAYS;
}

/** Sort longest-running first; ads without a start date go last, then newest first. */
export function byLongevity(a: Ad, b: Ad): number {
  const da = a.days_running ?? -1;
  const db = b.days_running ?? -1;
  if (db !== da) return db - da;
  const sa = a.started_at ? Date.parse(a.started_at) : 0;
  const sb = b.started_at ? Date.parse(b.started_at) : 0;
  return sb - sa;
}

const TLD_RE = /\.(com|co|io|app|ai|shop|store|org|net|dev|xyz|us|uk|de|fr|ca|au)$/i;

export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^https?:\/\//, '').replace(/^www\./, '');
  s = s.split(/[/?#]/)[0] ?? '';
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(s)) return null;
  return s;
}

export function looksLikeDomain(input: string): boolean {
  return normalizeDomain(input) !== null;
}

function slugifyName(input: string): string {
  return input.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'brand';
}

/**
 * Stable brand id (the D1 key). A domain keeps its full normalized hostname — `ridge.com`, `ridge.io` and
 * `ridge-co.uk` vs `ridge.co.uk` all stay distinct — while a bare name is slugified (`Ridge` → `ridge`).
 * Name slugs never contain a dot and domain ids always do, so the two can't collide either.
 */
export function slugifyBrand(input: string): string {
  return normalizeDomain(input) ?? slugifyName(input);
}

/**
 * Loose, TLD-less slug (`ridgelinesupply.com` → `ridgelinesupply`). Only for fuzzy matching such as demo
 * fixture lookup — never use it as a storage or cache key (different brands share it).
 */
export function looseBrandSlug(input: string): string {
  const domain = normalizeDomain(input);
  return slugifyName(domain ? domain.replace(TLD_RE, '') : input);
}

export function displayNameFromInput(input: string): string {
  const domain = normalizeDomain(input);
  const base = domain ? domain.replace(TLD_RE, '') : input.trim();
  return base
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 48) || 'Brand';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}

/** Model placeholders that mean "no hook" — never shown as if they were ad copy. */
const HOOK_PLACEHOLDER_RE = /^(not stated|n\/?a|none|null|unknown|unclear|no (clear |explicit |obvious )?hook( stated)?|not (clear|available|provided|applicable|visible)|[-–—.…]+)$/i;
const QUOTE_CHARS = `"'“”‘’«»„`;

/**
 * A hook as plain text: wrapping quotes removed (the UI adds its own) and placeholders ("Not stated") turned
 * into an empty string, so callers can fall back to the ad's own headline or copy.
 */
export function cleanHook(raw: string | null | undefined): string {
  let s = (raw ?? '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3 && s.length >= 2; i++) {
    if (!QUOTE_CHARS.includes(s[0]!) || !QUOTE_CHARS.includes(s[s.length - 1]!)) break;
    s = s.slice(1, -1).trim();
  }
  const bare = s.replace(/[.!]+$/, '');
  // "..." or "." is punctuation only: a placeholder, not a hook.
  return !bare || HOOK_PLACEHOLDER_RE.test(s) || HOOK_PLACEHOLDER_RE.test(bare) ? '' : s;
}

/**
 * A hook worth showing: `cleanHook`, minus hooks that only repeat the advertiser's name (older Google breakdowns
 * read the advertiser name as the ad's headline).
 */
export function hookText(raw: string | null | undefined, ...names: (string | null | undefined)[]): string {
  const hook = cleanHook(raw);
  const key = hook.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!key) return '';
  for (const n of names) if (n && key === n.toLowerCase().replace(/[^a-z0-9]/g, '')) return '';
  return hook;
}

export function platformLabel(p: Platform): string {
  return PLATFORM_LABELS[p] ?? p;
}

export function platformShortLabel(p: Platform): string {
  return PLATFORM_SHORT_LABELS[p] ?? p;
}

export function mediaTypeLabel(t: MediaType): string {
  switch (t) {
    case 'video':
      return 'Video';
    case 'image':
      return 'Image';
    case 'carousel':
      return 'Carousel';
    case 'text':
      return 'Text';
    default:
      return 'Ad';
  }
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

/* ------------------------------------------------------------------ */
/* Deterministic playbook stats                                         */
/* ------------------------------------------------------------------ */

export function buildPlatformMix(ads: Ad[]): PlaybookPlatformMix[] {
  const total = ads.length || 1;
  const counts = new Map<Platform, number>();
  for (const ad of ads) counts.set(ad.platform, (counts.get(ad.platform) ?? 0) + 1);
  return [...counts.entries()]
    .map(([platform, count]) => ({ platform, ads: count, share: Math.round((count / total) * 100) }))
    .sort((a, b) => b.ads - a.ads);
}

export function buildFormatMix(ads: Ad[]): PlaybookFormat[] {
  const total = ads.length || 1;
  const counts = new Map<string, number>();
  for (const ad of ads) {
    const key = mediaTypeLabel(ad.media_type);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([format, count]) => ({ format, ads: count, share: Math.round((count / total) * 100) }))
    .sort((a, b) => b.ads - a.ads);
}

/** Count offers across analyzed ads by their normalized offer text. */
export function buildOfferMix(ads: AdWithAnalysis[]): PlaybookOffer[] {
  const counts = new Map<string, { label: string; ads: number }>();
  for (const ad of ads) {
    const raw = ad.analysis?.offer?.trim();
    if (!raw) continue;
    const normalized = raw.toLowerCase().replace(/[.!]+$/g, '');
    // Placeholders, including qualified ones ("No explicit offer — a paper with the thesis…").
    if (/^(none|no explicit offer|no offer|n\/a|not stated|none stated|no offer stated|unclear|not clear)\b/.test(normalized)) continue;
    const existing = counts.get(normalized);
    if (existing) existing.ads += 1;
    else counts.set(normalized, { label: raw.replace(/[.]+$/g, ''), ads: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.ads - a.ads)
    .slice(0, 5)
    .map((o) => ({ offer: o.label, ads: o.ads }));
}

export interface PlaybookSynthesisInput {
  headline: string;
  summary: string;
  top_hooks: { hook: string; ad_id: string | null; reason?: string }[];
  offers: string[];
  plays: string[];
}

/**
 * Merge the AI synthesis with stats we can compute deterministically from the ads.
 * If the model returned no usable hooks, fall back to the longest-running analyzed ads.
 */
export function computePlaybook(ads: AdWithAnalysis[], synth: PlaybookSynthesisInput, mixSource?: Ad[], brandName?: string): Playbook {
  const byId = new Map(ads.map((a) => [a.id, a]));
  // Platform & format mix are computed over every fetched ad (when provided), not just the analyzed sample.
  const mixAds = mixSource && mixSource.length > 0 ? mixSource : ads;
  // The longest-running ad that is still live, across everything fetched ("…days and still live").
  const longest = Math.max(-1, ...mixAds.filter((a) => a.status === 'active').map((a) => a.days_running ?? -1));

  const hooks: PlaybookHook[] = [];
  const seenHooks = new Set<string>();
  const hookOf = (a: AdWithAnalysis): string => hookText(a.analysis?.hook, brandName);
  for (const h of synth.top_hooks) {
    const wanted = hookText(h.hook, brandName).toLowerCase();
    const match =
      (h.ad_id ? byId.get(h.ad_id) : undefined) ??
      (wanted ? ads.find((a) => hookOf(a).toLowerCase() === wanted) : undefined) ??
      (wanted ? ads.find((a) => hookOf(a).toLowerCase().includes(wanted.slice(0, 24))) : undefined);
    if (!match) continue;
    const hook = hookOf(match) || hookText(h.hook, brandName);
    if (!hook || seenHooks.has(hook.toLowerCase())) continue;
    seenHooks.add(hook.toLowerCase());
    hooks.push({
      hook,
      days_running: match.days_running,
      platform: match.platform,
      format: match.format_detail || mediaTypeLabel(match.media_type),
      ad_id: match.id,
    });
    if (hooks.length >= 3) break;
  }

  if (hooks.length === 0) {
    for (const ad of ads) {
      const hook = hookOf(ad);
      if (!hook || seenHooks.has(hook.toLowerCase())) continue;
      seenHooks.add(hook.toLowerCase());
      hooks.push({
        hook,
        days_running: ad.days_running,
        platform: ad.platform,
        format: ad.format_detail || mediaTypeLabel(ad.media_type),
        ad_id: ad.id,
      });
      if (hooks.length >= 3) break;
    }
  }

  const computedOffers = buildOfferMix(ads);
  const offers: PlaybookOffer[] = computedOffers.length
    ? computedOffers
    : synth.offers.filter(Boolean).slice(0, 4).map((offer) => ({ offer, ads: 0 }));

  return {
    headline: synth.headline || 'What this competitor is betting on',
    summary: synth.summary || '',
    platform_mix: buildPlatformMix(mixAds),
    top_hooks: hooks,
    offers,
    formats: buildFormatMix(mixAds),
    longest_running_days: longest >= 0 ? longest : null,
    plays: synth.plays.filter(Boolean).slice(0, 4),
  };
}

/* ------------------------------------------------------------------ */
/* Markdown exports                                                     */
/* ------------------------------------------------------------------ */

/** Customer-facing footer: no vendor names, no speed metrics. */
const MARKDOWN_FOOTER = '_Generated by XrayAds · days running is the signal._';

function mdHook(h: PlaybookHook): string {
  const days = h.days_running != null ? `${h.days_running} days` : 'start date hidden';
  return `- **"${h.hook}"** — running ${days} · ${platformLabel(h.platform)} · ${h.format}`;
}

export function buildTeardownMarkdown(r: TeardownResult): string {
  const lines: string[] = [];
  lines.push(`# ${r.brand.display_name} — ad teardown`);
  lines.push('');
  lines.push(
    `> ${r.total_ads} ads · ${r.platforms.filter((p) => p.status === 'ok').length} of ${r.platforms.length} platforms returned ads · fetched ${r.fetched_at} · mode: ${r.mode}`,
  );
  lines.push('> Longevity (days running) shows sustained investment — not proof of return. No spend, impressions, ROAS or conversions are estimated.');
  lines.push('');
  lines.push(`## ${r.playbook.headline}`);
  if (r.playbook.summary) {
    lines.push('');
    lines.push(r.playbook.summary);
  }
  if (r.playbook.plays.length) {
    // Lead with the answer: what to do first, before the supporting stats.
    lines.push('');
    lines.push('### Where to start');
    r.playbook.plays.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
  }
  lines.push('');
  lines.push('### Platform mix');
  for (const p of r.playbook.platform_mix) lines.push(`- ${platformLabel(p.platform)}: ${p.ads} ad${p.ads === 1 ? '' : 's'} (${p.share}%)`);
  lines.push('');
  lines.push('### Longest-running hooks');
  if (r.playbook.top_hooks.length) for (const h of r.playbook.top_hooks) lines.push(mdHook(h));
  else lines.push('- No hooks could be extracted.');
  lines.push('');
  lines.push('### Core offers');
  const analyzed = r.ads.filter((a) => a.analysis);
  const offerDenominator = analyzed.length === r.total_ads ? `${r.total_ads} ads` : `${analyzed.length} analyzed ads`;
  if (r.playbook.offers.length) for (const o of r.playbook.offers) lines.push(`- ${o.offer}${o.ads ? ` — in ${o.ads} of ${offerDenominator}` : ''}`);
  else lines.push('- No explicit offers found.');
  lines.push('');
  lines.push('### Dominant formats');
  for (const f of r.playbook.formats) lines.push(`- ${f.format}: ${f.share}% (${f.ads} ad${f.ads === 1 ? '' : 's'})`);
  if (r.playbook.longest_running_days != null) {
    lines.push('');
    lines.push(`**Longest-running ad:** ${r.playbook.longest_running_days} days and still live.`);
  }
  lines.push('');
  lines.push('### Platform coverage');
  for (const p of r.platforms) {
    lines.push(`- ${platformLabel(p.platform)}: ${p.status}${p.message ? ` — ${p.message}` : ''} (${p.ads} ad${p.ads === 1 ? '' : 's'})`);
  }
  lines.push('');
  lines.push('## Ads by longevity');
  // The analyzed ads (with breakdowns) lead; a teardown that returns every fetched ad lists the rest by count only.
  const listed = (analyzed.length ? analyzed : r.ads).slice().sort(byLongevity).slice(0, 30);
  if (r.ads.length > listed.length) lines.push('', `_${listed.length} of ${r.ads.length} ads shown below — the analyzed sample, longest running first._`);
  for (const ad of listed) {
    const days = ad.days_running != null ? `${ad.days_running}d` : '—';
    lines.push('');
    lines.push(`### ${platformLabel(ad.platform)} · ${ad.format_detail || mediaTypeLabel(ad.media_type)} · running ${days}${ad.status === 'stopped' ? ' (stopped)' : ''}`);
    if (ad.headline) lines.push(`**Headline:** ${ad.headline}`);
    if (ad.copy) lines.push(`**Copy:** ${ad.copy.replace(/\s+/g, ' ').slice(0, 400)}`);
    if (ad.analysis) {
      if (cleanHook(ad.analysis.hook)) lines.push(`- Hook: ${cleanHook(ad.analysis.hook)}`);
      lines.push(`- Angle: ${ad.analysis.angle}`);
      lines.push(`- Emotional trigger: ${ad.analysis.emotional_trigger}`);
      lines.push(`- Offer: ${ad.analysis.offer}`);
      lines.push(`- CTA: ${ad.analysis.cta}`);
      lines.push(`- Landing-page promise: ${ad.analysis.landing_page_promise}`);
    }
    if (ad.landing_url) lines.push(`- Landing page: ${ad.landing_url}`);
    if (ad.ad_library_url) lines.push(`- Ad library record: ${ad.ad_library_url}`);
  }
  lines.push('');
  lines.push('---');
  lines.push(MARKDOWN_FOOTER);
  return lines.join('\n');
}

const ANGLE_PLACEHOLDER_RE = /^(unclear(\s+angle)?|not stated|n\/a|none|unknown|—|-)$/i;

/** A cleaned angle phrase, or '' for placeholders like "Unclear angle". */
export function cleanAngle(raw: string | null | undefined): string {
  let s = (raw ?? '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3 && s.length >= 2; i++) {
    if (!QUOTE_CHARS.includes(s[0]!) || !QUOTE_CHARS.includes(s[s.length - 1]!)) break;
    s = s.slice(1, -1).trim();
  }
  const bare = s.replace(/[.!]+$/, '').trim();
  return !bare || ANGLE_PLACEHOLDER_RE.test(bare) ? '' : bare;
}

/** Distinct angles a brand is using, longest-running ad first (from the saved per-ad breakdowns). */
export function topAngles(t: { ads: AdWithAnalysis[] }, limit = 3): string[] {
  const ranked = [...t.ads].filter((a) => a.analysis?.angle).sort((a, b) => (b.days_running ?? -1) - (a.days_running ?? -1));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ad of ranked) {
    const angle = cleanAngle(ad.analysis?.angle);
    if (!angle) continue;
    const key = angle.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(angle);
    if (out.length >= limit) break;
  }
  return out;
}

export type SignalIntent = 'direct' | 'brand';

/** One observed competitor signal: an ad that keeps running, or a set of live variants of one hook. */
export interface SignalCard {
  brand: CompareBrand;
  ad: AdWithAnalysis;
  intent: SignalIntent;
  /** For "doubling down": how many live ads share this hook. */
  variants?: number;
}

export interface CompetitorSignals {
  /** Live 30+ days with an explicit offer or a direct-response CTA. */
  selling: SignalCard[];
  /** Live 30+ days with no offer and a soft/missing CTA — likely awareness or brand work. */
  brand: SignalCard[];
  /** 3+ live ads from one competitor sharing the same hook. */
  doublingDown: SignalCard[];
  /** How many competitors run ads on each platform. */
  platformPresence: { platform: Platform; withAds: number; total: number }[];
}

const HARD_CTA_RE = /\b(shop now|shop|buy now|buy|order now|order|free trial|start free|start now|start today|try free|try now|sign up|signup|get started|get a quote|book a demo|book a call|book now|request a demo|download|subscribe|claim|install|redeem|save now)\b/i;
const NO_OFFER_RE = /^(no explicit|not stated|none|n\/a|—|-)/i;

function hasOffer(ad: AdWithAnalysis): boolean {
  const offer = ad.analysis?.offer?.trim() ?? '';
  return Boolean(offer) && !NO_OFFER_RE.test(offer);
}

function hasHardCta(ad: AdWithAnalysis): boolean {
  const cta = `${(ad.cta ?? '').replace(/[_-]+/g, ' ')} ${ad.analysis?.cta ?? ''}`.trim();
  return HARD_CTA_RE.test(cta);
}

/** What the sampled competitor ads show: what they keep running, and whether it looks built to sell or to build the brand. */
export function competitorSignals(competitors: CompareBrand[]): CompetitorSignals {
  const selling: SignalCard[] = [];
  const brand: SignalCard[] = [];
  const doublingDown: SignalCard[] = [];

  for (const brandItem of competitors) {
    const live = brandItem.teardown.ads.filter((a) => a.status === 'active');
    // Intent labels need the ad's breakdown; an unanalyzed ad can't tell us whether it has an offer or a soft CTA.
    const dated = live
      .filter((a) => a.analysis && a.days_running != null && a.days_running >= 30)
      .sort((a, b) => (b.days_running ?? 0) - (a.days_running ?? 0));
    const sellAd = dated.find((a) => hasOffer(a) || hasHardCta(a));
    if (sellAd) selling.push({ brand: brandItem, ad: sellAd, intent: 'direct' });
    const brandAd = dated.find((a) => !hasOffer(a) && !hasHardCta(a));
    if (brandAd) brand.push({ brand: brandItem, ad: brandAd, intent: 'brand' });

    // 3+ live ads sharing one hook: the advertiser keeps producing variants of the same message.
    const groups = new Map<string, AdWithAnalysis[]>();
    for (const ad of live) {
      // Only the analyzed hook: headlines on TikTok are sometimes just the advertiser name.
      const hook = hookText(ad.analysis?.hook, brandItem.brand.display_name);
      if (!hook) continue;
      const key = hook.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!key) continue;
      const list = groups.get(key) ?? [];
      list.push(ad);
      groups.set(key, list);
    }
    let best: AdWithAnalysis[] = [];
    for (const list of groups.values()) {
      if (list.length < 3) continue;
      const longest = Math.max(...list.map((a) => a.days_running ?? 0));
      const bestLongest = best.length ? Math.max(...best.map((a) => a.days_running ?? 0)) : -1;
      if (list.length > best.length || (list.length === best.length && longest > bestLongest)) best = list;
    }
    if (best.length >= 3) {
      const top = best.slice().sort((a, b) => (b.days_running ?? 0) - (a.days_running ?? 0))[0]!;
      doublingDown.push({ brand: brandItem, ad: top, intent: 'direct', variants: best.length });
    }
  }

  selling.sort((a, b) => (b.ad.days_running ?? 0) - (a.ad.days_running ?? 0));
  brand.sort((a, b) => (b.ad.days_running ?? 0) - (a.ad.days_running ?? 0));
  doublingDown.sort((a, b) => (b.variants ?? 0) - (a.variants ?? 0) || (b.ad.days_running ?? 0) - (a.ad.days_running ?? 0));

  const platformPresence = PLATFORMS.map((platform) => {
    // Only platforms that were actually queried count: an errored or skipped lookup is unknown, not zero.
    const queried = competitors
      .map((c) => c.teardown.platforms.find((p) => p.platform === platform))
      .filter((p): p is NonNullable<typeof p> => Boolean(p) && (p!.status === 'ok' || p!.status === 'empty'));
    return { platform, withAds: queried.filter((p) => p.ads > 0).length, total: queried.length };
  });

  return {
    selling: selling.slice(0, 3),
    brand: brand.slice(0, 3),
    doublingDown: doublingDown.slice(0, 3),
    platformPresence,
  };
}

function signalLine(card: SignalCard, mode: 'sell' | 'brand' | 'variants'): string {
  const ad = card.ad;
  const hook = cleanHook(ad.analysis?.hook ?? ad.headline ?? ad.copy.slice(0, 120));
  const angle = cleanAngle(ad.analysis?.angle);
  const offer = ad.analysis?.offer && !NO_OFFER_RE.test(ad.analysis.offer) ? ad.analysis.offer : '';
  const rawCta = (ad.cta || ad.analysis?.cta || '').trim();
  const cta = rawCta && !NO_OFFER_RE.test(rawCta) ? rawCta : '';
  const platform = platformLabel(ad.platform);
  const format = ad.format_detail || ad.media_type;
  const days = ad.days_running != null ? `${ad.days_running} days` : 'start date hidden';
  const title = hook || angle || ad.copy.replace(/\s+/g, ' ').trim().slice(0, 90);
  const head = mode === 'variants'
    ? `- **${card.brand.brand.display_name}** — ${card.variants ?? 0} live variants of “${title}” · longest ${days} · ${platform}`
    : `- **${card.brand.brand.display_name}** — “${title}” · ${days} · ${platform} · ${format}`;
  const extra: string[] = [];
  if (angle && hook) extra.push(`  - Angle: ${angle}`);
  if (offer) extra.push(`  - Offer: ${offer}`);
  if (cta) extra.push(`  - CTA: ${cta}`);
  if (ad.ad_library_url) extra.push(`  - Ad: ${ad.ad_library_url}`);
  return [head, ...extra].join('\n');
}

export function buildCompareMarkdown(r: CompareResult): string {
  const lines: string[] = [];
  const signals = competitorSignals(r.competitors);
  const sampled = r.competitors.filter((c) => c.teardown.ads.length > 0).length;
  lines.push('# What your competitors are running');
  lines.push('');
  lines.push(`> ${r.competitors.length} brands · ${r.total_ads} active ads · mode: ${r.mode} · running time shows what they keep paying for, not what it earns`);
  lines.push('');
  lines.push(`## ${r.my_domain} at a glance`);
  lines.push("_From your homepage or description. We haven't analyzed your own ads._");
  lines.push(`- **Product:** ${r.brand_summary.product}`);
  lines.push(`- **Target buyer:** ${r.brand_summary.target_buyer}`);
  lines.push(`- **Value prop:** ${r.brand_summary.value_prop}`);
  lines.push('');
  lines.push('## Where they advertise');
  for (const p of signals.platformPresence) {
    lines.push(`- ${platformLabel(p.platform)}: ${p.withAds} of ${p.total} competitors`);
  }
  lines.push('');
  lines.push('## What competitors keep running');
  lines.push('_Based on sampled competitor ads. Repetition and running time show what advertisers keep paying for — not spend, reach or sales._');
  const groups: { title: string; note: string; cards: SignalCard[]; mode: 'sell' | 'brand' | 'variants' }[] = [
    {
      title: 'Kept running · built to sell',
      note: 'Live 30+ days with a direct offer or buy-now ask. Running time shows what they keep paying for — not what it earns.',
      cards: signals.selling,
      mode: 'sell',
    },
    {
      title: 'Kept running · likely brand building',
      note: 'Live 30+ days with no offer and a soft or missing call to action. May be awareness or brand work — it shows commitment, not return.',
      cards: signals.brand,
      mode: 'brand',
    },
    {
      title: 'Doubling down',
      note: 'Several live variants of one message — they keep making new versions of the same pitch.',
      cards: signals.doublingDown,
      mode: 'variants',
    },
  ];
  for (const g of groups) {
    lines.push('');
    lines.push(`### ${g.title}`);
    lines.push(`_${g.note}_`);
    if (g.cards.length === 0) lines.push('None in this sample.');
    else for (const card of g.cards) lines.push(signalLine(card, g.mode));
  }
  lines.push('');
  lines.push('## Side-by-side');
  for (const c of r.competitors) {
    const t = c.teardown;
    const platforms = t.platforms
      .filter((p) => p.ads > 0)
      .map((p) => `${platformShortLabel(p.platform)} ${p.ads}`)
      .join(' · ');
    lines.push('');
    lines.push(`### ${c.brand.display_name} (${c.brand.domain ?? c.brand.query})`);
    lines.push(`- Active ads indexed: ${t.total_ads}`);
    lines.push(`- Platforms: ${platforms || 'none returned ads'}`);
    const top = t.playbook.top_hooks[0];
    if (top) lines.push(`- Longest-running hook: "${top.hook}" — ${top.days_running ?? '?'} days · ${platformLabel(top.platform)}`);
    const angles = topAngles(t, 3);
    if (angles.length) lines.push(`- Selling angles: ${angles.join(' · ')}`);
    if (t.playbook.offers[0]) lines.push(`- Core offer: ${t.playbook.offers[0].offer}`);
    if (t.playbook.formats[0]) lines.push(`- Dominant format: ${t.playbook.formats[0].format} (${t.playbook.formats[0].share}%)`);
  }
  lines.push('');
  lines.push('## Angles worth testing');
  lines.push(`_Based on ads sampled from ${sampled} competitor${sampled === 1 ? '' : 's'} and your brand summary. We haven't analyzed your own ads. Not seen or rarely seen in the sampled ads — treat these as hypotheses, not safe bets._`);
  r.gaps.forEach((g, i) => {
    lines.push('');
    lines.push(`### ${i + 1}. ${g.title}`);
    lines.push(`${g.why_open}`);
    lines.push(`- **Hook to test:** "${g.hook_to_test}"`);
    lines.push(`- **Format:** ${g.format}`);
    if (g.evidence) lines.push(`- **Evidence:** ${g.evidence}`);
  });
  lines.push('');
  lines.push('---');
  lines.push(MARKDOWN_FOOTER);
  return lines.join('\n');
}

export function buildDiffMarkdown(r: DiffResult): string {
  const lines: string[] = [];
  lines.push(`# ${r.brand.display_name} — snapshot diff`);
  lines.push('');
  if (!r.has_previous) {
    lines.push('_Only one snapshot exists so far. Run a fresh fetch later to compare against this one._');
    return lines.join('\n');
  }
  lines.push(`> ${r.fetched_at} vs ${r.previous_at} · ${r.new_ads.length} newly launched · ${r.stopped_ads.length} stopped · ${r.still_active} still active`);
  lines.push('');
  lines.push('## Newly launched');
  if (r.new_ads.length === 0) lines.push('- None.');
  for (const ad of r.new_ads) {
    lines.push(`- [${platformShortLabel(ad.platform)}] ${ad.headline || ad.copy.slice(0, 120) || ad.id}${ad.started_at ? ` — started ${ad.started_at.slice(0, 10)}` : ''}`);
  }
  lines.push('');
  lines.push('## Stopped');
  if (r.stopped_ads.length === 0) lines.push('- None.');
  for (const ad of r.stopped_ads) {
    lines.push(`- [${platformShortLabel(ad.platform)}] ${ad.headline || ad.copy.slice(0, 120) || ad.id} — ran ${ad.days_running ?? '?'} days`);
  }
  return lines.join('\n');
}
