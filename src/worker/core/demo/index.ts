import type { Ad, AdAnalysis, AdWithAnalysis, BrandInfo, BrandSummary, CompetitorSuggestion, Gap, Playbook, Platform, ProfileSearchResult } from '../../../shared/types';
import { byLongevity, computePlaybook, DAY_MS, initials, looseBrandSlug } from '../../../shared/format';
import type { DemoBrandDef, DemoSeed } from './types';
import { ridgeline } from './ridgeline';
import { fieldGreens, halcyon, rooted, verdant } from './greens';
import { beacon } from './beacon';

export type { DemoBrandDef, DemoSeed } from './types';

export const DEMO_BRANDS: DemoBrandDef[] = [ridgeline, halcyon, beacon, verdant, fieldGreens, rooted];

export const DEMO_NOTICE =
  'Demo mode: these are sample results (fictional brands and ad copy). Turn Demo Mode off to see live ads.';

export function listDemoBrands(): { query: string; name: string; domain: string; category: string }[] {
  return DEMO_BRANDS.map((b) => ({ query: b.query, name: b.name, domain: b.domain, category: b.category }));
}

export function demoBrandInfo(def: DemoBrandDef): BrandInfo {
  return { id: def.id, query: def.query, domain: def.domain, display_name: def.name, initials: initials(def.name) };
}

export function resolveDemoBrand(query: string): { def: DemoBrandDef; matched: boolean } {
  const raw = query.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  // Fuzzy, TLD-less match on purpose (demo only): `ridgelinesupply.com`, `ridgelinesupply.io` and "Ridgeline Supply" all find the fixture.
  const slug = looseBrandSlug(query);
  for (const def of DEMO_BRANDS) {
    if (raw === def.domain || raw === def.id || raw === def.name.toLowerCase() || slug === def.id) return { def, matched: true };
    if (def.aliases.includes(raw) || def.aliases.includes(slug)) return { def, matched: true };
  }
  return { def: ridgeline, matched: false };
}

function adLibraryUrl(seed: DemoSeed, ext: string, index: number): string {
  switch (seed.p) {
    case 'meta':
      return `https://www.facebook.com/ads/library/?id=${1000000000 + index * 7919}`;
    case 'google':
      return `https://adstransparency.google.com/advertiser/AR0DEMO${index}/creative/CR0DEMO${index}`;
    case 'linkedin':
      return `https://www.linkedin.com/ad-library/detail/${1629532000 + index * 131}`;
    case 'tiktok':
      return `https://library.tiktok.com/ads/detail/?ad_id=${7300000000000000000n + BigInt(index * 104729)}`;
  }
}

/** Deterministic simulated AI latency per ad (ms), used only to pace demo streaming. */
export function demoAnalysisLatency(adId: string): number {
  let h = 0;
  for (let i = 0; i < adId.length; i++) h = (h * 31 + adId.charCodeAt(i)) >>> 0;
  return 380 + (h % 520);
}

export function buildDemoAds(def: DemoBrandDef, nowMs: number): AdWithAnalysis[] {
  const ads = def.seeds.map((seed, i) => {
    const ext = `demo-${def.id}-${String(i + 1).padStart(2, '0')}`;
    const id = `${seed.p}:${ext}`;
    const started_at = new Date(nowMs - seed.d * DAY_MS).toISOString();
    const analysis: AdAnalysis = {
      hook: seed.a[0],
      angle: seed.a[1],
      emotional_trigger: seed.a[2],
      offer: seed.a[3],
      landing_page_promise: seed.a[4],
      format: seed.a[5],
      cta: seed.cta,
      confidence: 'high',
    };
    const ad: AdWithAnalysis = {
      id,
      external_id: ext,
      brand_id: def.id,
      platform: seed.p,
      status: 'active',
      started_at,
      ended_at: null,
      days_running: seed.d,
      copy: seed.copy,
      headline: seed.title ?? (seed.p === 'meta' || seed.p === 'linkedin' || seed.p === 'tiktok' ? seed.h.replace(/\n/g, ' ') : null),
      cta: seed.cta,
      landing_url: seed.lp ? `https://${def.domain}${seed.lp}` : null,
      media_type: seed.f,
      media_url: null,
      thumbnail_url: null,
      transcript: seed.tr ?? null,
      ad_library_url: adLibraryUrl(seed, ext, i + 1),
      format_detail: seed.fmt,
      analysis,
      analysis_latency_ms: demoAnalysisLatency(id),
      analysis_cached: false,
    };
    return ad;
  });
  return ads.sort(byLongevity);
}

export function demoPlaybook(def: DemoBrandDef, ads: AdWithAnalysis[], mixSource?: Ad[]): Playbook {
  return computePlaybook(
    ads,
    {
      headline: def.playbook.headline,
      summary: def.playbook.summary,
      top_hooks: [],
      offers: [],
      plays: def.playbook.plays,
    },
    mixSource,
  );
}

/* ------------------------------------------------------------------ */
/* Mode B — discovery, comparison set and gap report                   */
/* ------------------------------------------------------------------ */

export const DEMO_MY_BRAND_SUMMARY: BrandSummary = {
  product: 'Daily greens powder — 30 plants, probiotics and adaptogens in one scoop, third-party tested.',
  target_buyer: "Busy 25–45 year-olds who want nutrition they'll actually drink, not a salad they won't.",
  value_prop: '“Feel the difference in 14 days” — subscription-first, 30-day money-back guarantee.',
};

/** Category phrases the demo discovery "searched". */
export const DEMO_DISCOVER_PHRASES: string[] = ['greens powder', 'daily greens drink', 'superfood powder', 'powdered greens supplement'];

/**
 * Built at call time, not module load: in Workers, Date.now() during module evaluation is the isolate start
 * time, so dates computed at top level would be wrong.
 */
const demoDaysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();

export function demoCompetitorSuggestions(): CompetitorSuggestion[] {
  return [
  {
    name: 'Halcyon Greens',
    domain: 'halcyongreens.com',
    reason: 'Meta · 14 active ads found · across 3 phrases · longest running 212 days',
    match: 'direct',
    meta_page_id: '100064773659',
    evidence: {
      phrases: ['greens powder', 'daily greens drink', 'superfood powder'],
      ads_found: 14,
      creative_groups: 6,
      platforms: ['meta'],
      longest_days: 212,
      longest_started_at: demoDaysAgo(212),
      domain_known: true,
      samples: [
        { id: 'demo-halcyon-1', platform: 'meta', excerpt: 'Your greens, minus the chalky aftertaste.', started_at: demoDaysAgo(212), url: null },
        { id: 'demo-halcyon-2', platform: 'meta', excerpt: 'I gave up on greens powder until my dietitian handed me this.', started_at: demoDaysAgo(88), url: null },
      ],
    },
  },
  {
    name: 'Verdant Daily',
    domain: 'verdantdaily.com',
    reason: 'Meta + LinkedIn · 11 active ads found · across 4 phrases · longest running 186 days',
    match: 'direct',
    meta_page_id: '100071288441',
    evidence: {
      phrases: ['greens powder', 'daily greens drink', 'superfood powder', 'powdered greens supplement'],
      ads_found: 11,
      creative_groups: 5,
      platforms: ['meta', 'linkedin'],
      longest_days: 186,
      longest_started_at: demoDaysAgo(186),
      domain_known: true,
      samples: [
        { id: 'demo-verdant-1', platform: 'meta', excerpt: 'The subscription greens powder dietitians recommend.', started_at: demoDaysAgo(186), url: null },
        { id: 'demo-verdant-2', platform: 'linkedin', excerpt: 'Wellness benefits your whole team will actually use.', started_at: demoDaysAgo(64), url: null },
      ],
    },
  },
  {
    name: 'Field Greens Co',
    domain: 'fieldgreens.co',
    reason: 'Meta · 7 active ads found · across 2 phrases · longest running 96 days',
    match: 'direct',
    meta_page_id: '100080511202',
    evidence: {
      phrases: ['greens powder', 'daily greens drink'],
      ads_found: 7,
      creative_groups: 4,
      platforms: ['meta'],
      longest_days: 96,
      longest_started_at: demoDaysAgo(96),
      domain_known: true,
      samples: [
        { id: 'demo-field-1', platform: 'meta', excerpt: 'First order 20% off. Cancel anytime.', started_at: demoDaysAgo(96), url: null },
        { id: 'demo-field-2', platform: 'meta', excerpt: '30 plants. One scoop. No blender.', started_at: demoDaysAgo(41), url: null },
      ],
    },
  },
  {
    name: 'Rooted Ritual',
    domain: 'rootedritual.com',
    reason: 'Meta · 4 active ads found · across 1 phrase · longest running 141 days',
    match: 'adjacent',
    meta_page_id: '100093300517',
    evidence: {
      phrases: ['superfood powder'],
      ads_found: 4,
      creative_groups: 3,
      platforms: ['meta'],
      longest_days: 141,
      longest_started_at: demoDaysAgo(141),
      domain_known: true,
      samples: [
        { id: 'demo-rooted-1', platform: 'meta', excerpt: 'Morning ritual, upgraded: mushroom cocoa meets greens.', started_at: demoDaysAgo(141), url: null },
      ],
    },
  },
  ];
}



export const DEMO_GAPS: Gap[] = [
  {
    title: 'The taste objection, owned on TikTok',
    why_open:
      'Halcyon and Verdant both sell “greens that taste good” without showing a taste test in the ads we reviewed. We did not see a skeptic trying it in the sample.',
    hook_to_test: 'I made my greens-hating husband try this.',
    format: 'TikTok UGC · 0:20 · creator whitelist',
    evidence: 'No taste-test video appeared in the ads reviewed across the four competitors; they lead with ingredient counts or studio voiceover.',
  },
  {
    title: 'Founder-led YouTube pre-roll',
    why_open:
      'Three of four use studio voiceover in the ads reviewed. Only Halcyon puts a founder on camera — in a static on Meta, not in Google pre-roll.',
    hook_to_test: 'Why I put 30 plants in a scoop — and nothing else.',
    format: 'YouTube in-stream · 0:24 · founder to camera',
    evidence: 'No founder-led video appeared in the Google/YouTube ads reviewed across the four competitors.',
  },
  {
    title: 'Cost-per-day vs your coffee',
    why_open:
      'In the ads reviewed, every offer in the set is a first-order discount. We did not see the subscription framed as $1.10 a day against a $6 latte habit.',
    hook_to_test: '$1.10 a day vs your $6 latte.',
    format: 'Meta static + carousel · price anchor',
    evidence: 'All four competitors led with % off, free add-ons or BOGO in the ads reviewed; no per-day price anchor appeared.',
  },
  {
    title: 'Proof-first carousel on Meta',
    why_open:
      'Only Verdant runs carousels in the sample, and they sell flavours. We did not see an ad leading with third-party lab results and what each batch is tested for.',
    hook_to_test: 'The 4 things we test every batch for.',
    format: 'Meta carousel · 5 cards · lab report close-up',
    evidence: 'One of four ran carousels (Verdant, flavour lineup); no lab-result-led ad appeared in the ads reviewed.',
  },
];

export function demoCompareSet(competitors?: string[]): { defs: DemoBrandDef[]; notices: string[] } {
  const notices: string[] = [];
  if (!competitors || competitors.length === 0) {
    return { defs: [halcyon, verdant, fieldGreens, rooted], notices };
  }
  const defs: DemoBrandDef[] = [];
  for (const c of competitors.slice(0, 5)) {
    const { def, matched } = resolveDemoBrand(c);
    if (!matched) {
      notices.push(`"${c}" isn't in the demo data, so it was skipped. Turn Demo Mode off to fetch it live.`);
      continue;
    }
    if (!defs.includes(def)) defs.push(def);
  }
  if (defs.length === 0) {
    notices.push("None of these competitors are in the demo data, so the sample greens-powder set is shown instead.");
    return { defs: [halcyon, verdant, fieldGreens, rooted], notices };
  }
  return { defs, notices };
}

export function demoStoppedAd(def: DemoBrandDef, nowMs: number): AdWithAnalysis {
  const id = `meta:demo-${def.id}-stopped`;
  return {
    id,
    external_id: `demo-${def.id}-stopped`,
    brand_id: def.id,
    platform: 'meta',
    status: 'stopped',
    started_at: new Date(nowMs - 96 * DAY_MS).toISOString(),
    ended_at: new Date(nowMs - 5 * DAY_MS).toISOString(),
    days_running: 91,
    copy: 'Our original bifold, retired. Thanks to everyone who carried one.',
    headline: 'The original bifold is retired',
    cta: 'Shop now',
    landing_url: `https://${def.domain}/`,
    media_type: 'image',
    media_url: null,
    thumbnail_url: null,
    transcript: null,
    ad_library_url: null,
    format_detail: 'Image',
    analysis: {
      hook: 'The original bifold is retired',
      angle: 'Retire the legacy product to nudge buyers toward the current hero SKU.',
      emotional_trigger: 'Nostalgia — end of an era',
      offer: 'No explicit offer',
      landing_page_promise: 'The current lineup that replaces the retired product.',
      format: 'Announcement static',
      cta: 'Shop now',
      confidence: 'medium',
    },
    analysis_latency_ms: null,
    analysis_cached: false,
  };
}

/** Demo profile search: the fixture brands whose name matches, one profile per platform they advertise on. */
export function demoProfileSearch(query: string, country: string, platforms: Platform[]): ProfileSearchResult {
  const q = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  const hits = DEMO_BRANDS.filter((b) => b.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(q) || b.domain.includes(q));
  const pool = hits.length ? hits : DEMO_BRANDS.slice(0, 2);
  const results: ProfileSearchResult['results'] = {};
  const seed = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  for (const platform of platforms) {
    results[platform] = pool.map((b, i) => ({
      platform,
      id: platform === 'google' ? `AR${String(seed(b.domain)).padStart(20, '0')}` : String(seed(`${platform}:${b.domain}`)),
      name: platform === 'google' ? `${b.name} Inc.` : b.name,
      image: null,
      detail: platform === 'meta' ? `${b.category} · ${12 + i * 7}K likes` : platform === 'google' ? `US · ~${40 + i * 25} ads` : platform === 'linkedin' ? `${3 + i} recent ads in the search` : null,
      verified: platform === 'meta' && i === 0,
      url: null,
    }));
  }
  return { query, country, results, errors: {}, domains: pool.map((b) => b.domain), mode: 'demo' };
}
