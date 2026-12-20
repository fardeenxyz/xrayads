/**
 * Daily refresh of tracked brands (called from the Cron Trigger in index.ts). Per brand: re-fetch the ad lists only —
 * no AI calls, no enrichment — so new ads get a first_seen_at and complete lists mark missing ads stopped. Then, when
 * DIGEST_WEBHOOK_URL is set, post one Slack-compatible summary of what changed.
 */
import type { Env } from './env';
import { isDemo, readConfig } from './env';
import { createEngine, type TrackedRefreshResult } from './core/engine';
import { getTrackedBrands, TRACKED_BRANDS_LIMIT } from './core/d1';
import { adLine } from './core/tracking';
import { SYSTEM_CALLER } from './limits';

export interface TrackedRefreshSummary {
  skipped?: 'demo' | 'config';
  checked: number;
  total_new: number;
  total_stopped: number;
  results: TrackedRefreshResult[];
  digest: 'sent' | 'failed' | 'none';
}

/**
 * Refresh up to `maxBrands` tracked brands (least recently refreshed first, so a small cap still rotates through all
 * of them), one brand at a time. A failing brand is logged and skipped; the rest still run.
 */
export async function refreshTrackedBrands(env: Env, opts: { maxBrands?: number } = {}): Promise<TrackedRefreshSummary> {
  const empty: TrackedRefreshSummary = { checked: 0, total_new: 0, total_stopped: 0, results: [], digest: 'none' };
  try {
    if (isDemo(readConfig(env))) return { ...empty, skipped: 'demo' };
  } catch (err) {
    console.error('[xrayads] tracked refresh skipped: configuration error', err instanceof Error ? err.message : err);
    return { ...empty, skipped: 'config' };
  }
  const cap = Math.max(0, Math.min(TRACKED_BRANDS_LIMIT, Math.floor(opts.maxBrands ?? TRACKED_BRANDS_LIMIT)));
  if (cap === 0) return empty;
  const rows = await getTrackedBrands(env.DB, cap);
  const results: TrackedRefreshResult[] = [];
  for (const row of rows) {
    try {
      // One engine per brand: each gets its own subrequest budget and claims its own 'ads' operation (global cap only).
      results.push(await createEngine(env, SYSTEM_CALLER).refreshTrackedBrand(row));
    } catch (err) {
      console.error(`[xrayads] tracked refresh failed for ${row.id}`, err);
      results.push({ brand_id: row.id, name: row.display_name ?? row.query, status: 'error', platforms: [], new_ads: [], stopped_ads: [], message: 'Refresh failed.' });
    }
  }
  const summary: TrackedRefreshSummary = {
    checked: results.filter((r) => r.status === 'refreshed').length,
    total_new: results.reduce((n, r) => n + r.new_ads.length, 0),
    total_stopped: results.reduce((n, r) => n + r.stopped_ads.length, 0),
    results,
    digest: 'none',
  };
  console.log(`[xrayads] tracked refresh: ${summary.checked}/${rows.length} brands checked, ${summary.total_new} new, ${summary.total_stopped} stopped`);
  const url = env.DIGEST_WEBHOOK_URL?.trim();
  if (url && (summary.total_new > 0 || summary.total_stopped > 0)) summary.digest = (await postDigest(url, summary)) ? 'sent' : 'failed';
  return summary;
}

/**
 * Ad copy and brand names come from third parties: escape Slack's control characters (so "<!channel>" or a fake
 * link can't be injected), break Discord/Slack @-mentions, and drop markdown emphasis characters.
 */
function safeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/@/g, '@\u200b').replace(/[*_~`|]/g, ' ');
}

/** Only plain https links (no characters that could close or re-open a Slack link) make it into the digest. */
function safeLink(url: string | null | undefined): string | null {
  return url && /^https:\/\/[^\s<>|]+$/i.test(url) ? url : null;
}

/** The digest message: Slack/Discord-compatible `text` (+ `content`), plus the structured per-brand counts. */
export function buildDigest(summary: TrackedRefreshSummary): Record<string, unknown> {
  const changed = summary.results.filter((r) => r.new_ads.length || r.stopped_ads.length);
  const lines = [`*XrayAds · what's new across your tracked brands* — ${summary.total_new} new, ${summary.total_stopped} stopped`];
  for (const r of changed) {
    lines.push('', `*${safeText(r.name)}* — ${r.new_ads.length} new, ${r.stopped_ads.length} stopped`);
    for (const ad of r.new_ads.slice(0, 3)) {
      const link = safeLink(ad.ad_library_url);
      lines.push(`• New · ${safeText(adLine(ad))}${link ? ` <${link}|ad library>` : ''}`);
    }
    if (r.new_ads.length > 3) lines.push(`• …and ${r.new_ads.length - 3} more new`);
    for (const ad of r.stopped_ads.slice(0, 2)) lines.push(`• Stopped · ${safeText(adLine(ad))}`);
  }
  const text = lines.join('\n');
  return {
    text,
    content: text.length > 1900 ? `${text.slice(0, 1899)}…` : text,
    // Discord: never ping anyone, whatever the text holds.
    allowed_mentions: { parse: [] },
    xrayads: {
      checked: summary.checked,
      total_new: summary.total_new,
      total_stopped: summary.total_stopped,
      brands: changed.map((r) => ({
        id: r.brand_id,
        name: r.name,
        new_ads: r.new_ads.length,
        stopped_ads: r.stopped_ads.length,
        new_ad_ids: r.new_ads.slice(0, 20).map((a) => a.id),
      })),
    },
  };
}

/** POST the digest. The URL is a secret: it is never logged. */
async function postDigest(url: string, summary: TrackedRefreshSummary): Promise<boolean> {
  if (!/^https?:\/\//i.test(url)) {
    console.error('[xrayads] DIGEST_WEBHOOK_URL must be an http(s) URL; digest not sent');
    return false;
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildDigest(summary)),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`[xrayads] digest webhook answered ${res.status}`);
    return res.ok;
  } catch (err) {
    console.error('[xrayads] digest webhook failed', err instanceof Error ? err.name : 'error');
    return false;
  }
}
