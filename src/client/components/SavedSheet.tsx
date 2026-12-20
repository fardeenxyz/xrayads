import { For, Show, createEffect, createSignal, on, type JSX } from 'solid-js';
import type { AdWithAnalysis, BriefResult } from '../../shared/types';
import { hookText } from '../../shared/format';
import { apiPost } from '../lib/api';
import { formatLabel, PLATFORM_SHORT } from '../lib/creative';
import { app, copyText, openSavedAd, saved, savedPersistError, unsaveAd, type SavedAd } from '../lib/store';
import { PlatformBadge } from './AdCard';
import { CreativePreview } from './CreativePreview';
import { BookmarkIcon, CopyIcon, XIcon } from './Icons';
import { Button } from './ui/button';
import { Sheet, SheetContent, SheetTitle } from './ui/sheet';

function savedDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The line under the preview: the AI hook when there is one, else the ad's own headline or first copy line. */
function savedLine(s: SavedAd): string {
  const ad: AdWithAnalysis = s.ad;
  const hook = hookText(ad.analysis?.hook, s.brand, ad.advertiser);
  if (hook) return `“${hook}”`;
  if (ad.headline?.trim()) return ad.headline.trim();
  return (ad.copy || '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
}

/** The swipe file: every ad saved from a teardown drawer, kept in this browser. */
export function SavedSheet(): JSX.Element {
  const [brief, setBrief] = createSignal<BriefResult | null>(null);
  const [briefBusy, setBriefBusy] = createSignal(false);
  const [briefError, setBriefError] = createSignal<string | null>(null);
  const [briefCount, setBriefCount] = createSignal(0);
  const [copied, setCopied] = createSignal(false);
  const [copiedList, setCopiedList] = createSignal(false);
  // Only ads saved in the current mode feed the brief: live ads never send demo fixtures to the model (or the reverse).
  const pool = () => saved().filter((s) => s.demo === app.demo());
  const BRIEF_MAX = 30;
  // The saved list or the mode changed (added/removed/toggled): an old brief no longer describes it.
  createEffect(on(() => `${app.demo() ? 'd' : 'l'}:${saved().map((s) => `${s.id}${s.demo ? '!' : ''}`).join('|')}`, () => { briefGen++; setBrief(null); setBriefError(null); setBriefBusy(false); }, { defer: true }));
  let briefGen = 0;

  const open = (id: string) => {
    app.setSheet(null);
    openSavedAd(id);
  };

  /** Turn the saved ads into a one-page creative brief (one AI call; Demo Mode computes it without AI). */
  const writeBrief = async () => {
    if (briefBusy() || pool().length === 0) return;
    const mine = ++briefGen;
    setBriefBusy(true);
    setBriefError(null);
    try {
      const chosen = pool().slice(0, BRIEF_MAX);
      const res = await apiPost<BriefResult>('/api/brief', {
        demo: app.demo(),
        ads: chosen.map((s) => ({
          id: s.id,
          brand: s.brand,
          platform: s.ad.platform,
          format: formatLabel(s.ad),
          headline: s.ad.headline ?? null,
          copy: s.ad.copy || '',
          hook: hookText(s.ad.analysis?.hook, s.brand, s.ad.advertiser) || '',
          angle: s.ad.analysis?.angle ?? '',
          offer: s.ad.analysis?.offer ?? '',
          cta: s.ad.cta ?? '',
          days_running: s.ad.days_running ?? null,
        })),
      });
      if (mine !== briefGen) return; // list or mode changed while the brief was being written
      setBriefCount(chosen.length);
      setBrief(res);
    } catch (err) {
      if (mine !== briefGen) return;
      setBriefError(err instanceof Error ? err.message : 'The brief could not be written — try again.');
    } finally {
      if (mine === briefGen) setBriefBusy(false);
    }
  };
  /** The whole swipe file as Markdown: one entry per saved ad, untrusted text escaped and on one line. */
  const copyList = async () => {
    const md = (v: string) => v.replace(/\s+/g, ' ').trim().replace(/([\\`*_{}\[\]()#+\-.!|>~<])/g, '\\$1');
    const href = (v: string | null | undefined) => (v && /^https?:\/\//i.test(v) ? v.replace(/[\s()<>]/g, (c) => encodeURIComponent(c)) : null);
    const lines: string[] = [`# Saved ads — ${saved().length} ad${saved().length === 1 ? '' : 's'}`, ''];
    for (const s of saved()) {
      const ad = s.ad;
      const platform = PLATFORM_SHORT[ad.platform] ?? ad.platform;
      const span = ad.days_running == null ? '' : ad.status === 'stopped' ? ` · ran ${ad.days_running} days` : ` · running ${ad.days_running} days`;
      lines.push(`## ${md(s.brand)} · ${platform} · ${md(formatLabel(ad))}${span} · saved ${s.saved_at.slice(0, 10)}`);
      const line = savedLine(s);
      if (line) lines.push(`- **Hook:** ${md(line)}`);
      const copy = (ad.copy || '').replace(/\s+/g, ' ').trim();
      if (copy) lines.push(`- **Copy:** ${md(copy.slice(0, 400))}${copy.length > 400 ? '…' : ''}`);
      const landing = href(ad.landing_url);
      if (landing) lines.push(`- Landing page: ${landing}`);
      const record = href(ad.ad_library_url);
      if (record) lines.push(`- Ad library record: ${record}`);
      lines.push('');
    }
    lines.push('---', '_Saved with XrayAds · days running is the signal._');
    if (await copyText(lines.join('\n'))) {
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 1600);
    }
  };

  const copyBrief = async () => {
    if (!brief()) return;
    if (await copyText(brief()!.markdown)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <Sheet open={app.sheet() === 'saved'} onOpenChange={(o) => { if (!o) app.setSheet(null); }}>
      <SheetContent position="right" class="flex w-full max-w-[560px] flex-col gap-0 p-0">
        <SheetTitle class="sr-only">Saved ads</SheetTitle>
        <div class="flex items-start justify-between gap-3 border-b border-line px-6 py-5 pr-14">
          <div>
            <h2 class="text-h2 font-semibold">Saved ads</h2>
            <p class="mt-0.5 text-small text-ink-quiet">Your swipe file — ads you saved from any teardown, kept in this browser.</p>
          </div>
          <div class="mt-1 flex flex-none items-center gap-2">
            <Show when={saved().length > 0}>
              <Button type="button" variant="outline" size="sm" onClick={() => void copyList()}>
                <Show when={copiedList()} fallback={<><CopyIcon /> Copy list</>}>
                  ✓ Copied
                </Show>
              </Button>
            </Show>
            <Button type="button" variant="dark" size="sm" disabled={pool().length === 0 || briefBusy()} onClick={() => void writeBrief()}>
              {briefBusy() ? 'Writing…' : brief() ? 'Rewrite brief' : 'Write a brief'}
            </Button>
          </div>
        </div>
        <div class="flex-1 space-y-3 overflow-y-auto px-6 py-5" data-name="Saved ads list">
          <Show when={briefError()}>
            <p class="rounded-md border border-danger bg-danger-soft px-3.5 py-2.5 text-small text-danger">{briefError()}</p>
          </Show>
          <Show when={brief()}>
            {(b) => (
              <article class="rounded-lg border border-line bg-ground p-4" data-name="Creative brief">
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <div class="font-mono text-micro font-semibold uppercase tracking-[0.08em] text-ink-quiet">
                      Creative brief · {briefCount()} saved ad{briefCount() === 1 ? '' : 's'}
                      <Show when={pool().length > BRIEF_MAX}> (the {BRIEF_MAX} most recent)</Show>
                    </div>
                    <h3 class="mt-1 text-h2 font-semibold">{b().headline}</h3>
                  </div>
                  <Button type="button" variant="outline" size="sm" class="flex-none" onClick={() => void copyBrief()}>
                    <Show when={copied()} fallback={<><CopyIcon /> Copy</>}>
                      ✓ Copied
                    </Show>
                  </Button>
                </div>
                <Show when={b().summary}>
                  <p class="mt-2 text-body leading-relaxed text-ink">{b().summary}</p>
                </Show>
                <Show when={b().hooks.length > 0}>
                  <div class="mt-4 text-small font-semibold text-ink-quiet">Hooks worth stealing</div>
                  <ul class="mt-1.5 space-y-1.5">
                    <For each={b().hooks}>
                      {(h) => (
                        <li class="text-small">
                          <span class="font-semibold">“{h.hook}”</span>
                          <Show when={h.why}>
                            <span class="text-ink-quiet"> — {h.why}</span>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <Show when={b().angles.length > 0}>
                  <div class="mt-4 text-small font-semibold text-ink-quiet">Angles in play</div>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    <For each={b().angles}>{(a) => <span class="rounded-sm bg-surface px-2 py-1 text-small text-ink">{a}</span>}</For>
                  </div>
                </Show>
                <Show when={b().tests.length > 0}>
                  <div class="mt-4 text-small font-semibold text-ink-quiet">Concepts to test</div>
                  <ol class="mt-1.5 space-y-2">
                    <For each={b().tests}>
                      {(t) => (
                        <li class="text-small">
                          <span class="font-semibold">{t.hook}</span>
                          <Show when={t.format}>
                            <span class="text-ink-quiet"> · {t.format}</span>
                          </Show>
                          <Show when={t.why}>
                            <span class="block text-ink-quiet">{t.why}</span>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ol>
                </Show>
              </article>
            )}
          </Show>
          <Show when={savedPersistError()}>
            <p class="rounded-md border border-warn bg-warn-soft px-3.5 py-2.5 text-small text-warn-ink">This browser isn't letting the page store saved ads, so they'll last for this visit only.</p>
          </Show>
          <Show
            when={saved().length > 0}
            fallback={
              <div class="rounded-lg border border-dashed border-line-strong px-5 py-8 text-center">
                <div class="mx-auto mb-3 flex size-10 items-center justify-center rounded-md bg-sunken text-ink-quiet">
                  <BookmarkIcon size={16} />
                </div>
                <p class="text-body font-semibold">No saved ads yet</p>
                <p class="mx-auto mt-1 max-w-[320px] text-small text-ink-quiet">Open any ad from a teardown and press “Save ad” to keep it here — hook, breakdown and all.</p>
              </div>
            }
          >
            <For each={saved()}>
              {(s) => (
                <article class="overflow-hidden rounded-lg border border-line bg-surface" data-name={`Saved ad · ${s.id}`}>
                  <div class="flex items-center gap-2 px-3.5 pb-2 pt-3">
                    <PlatformBadge platform={s.ad.platform} />
                    <span class="min-w-0 truncate text-small font-semibold">{s.brand}</span>
                    <span class="truncate text-small text-ink-quiet">· {formatLabel(s.ad)}</span>
                    <span class="ml-auto flex-none font-mono text-micro text-ink-faint">{savedDate(s.saved_at)}</span>
                    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${s.brand} ad from saved`} onClick={() => unsaveAd(s.id)}>
                      <XIcon />
                    </Button>
                  </div>
                  <CreativePreview ad={s.ad} brandName={s.brand} size="card" demo={s.demo} />
                  <div class="flex items-center gap-3 px-3.5 pb-3 pt-2.5">
                    <p class="line-clamp-2 min-w-0 flex-1 text-small font-semibold">{savedLine(s) || formatLabel(s.ad)}</p>
                    <Button type="button" variant="outline" size="sm" class="flex-none" onClick={() => open(s.id)}>
                      Open
                    </Button>
                  </div>
                </article>
              )}
            </For>
          </Show>
        </div>
      </SheetContent>
    </Sheet>
  );
}
