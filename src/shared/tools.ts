import type { z } from 'zod';
import {
  compareInputSchema,
  diffInputSchema,
  discoverInputSchema,
  fetchAdsInputSchema,
  teardownInputSchema,
  profileSearchInputSchema,
  searchAdsInputSchema,
  trackBrandInputSchema,
  whatsNewInputSchema,
} from './schemas';

/**
 * One shared tool registry. The MCP server, the REST API (`POST /api/tools/:name`),
 * and the SSE routes all read names, descriptions and input schemas from here.
 */
export interface ToolDef {
  name: ToolName;
  title: string;
  description: string;
  schema: z.ZodObject<z.ZodRawShape>;
  /** MCP tool annotations */
  annotations: { readOnlyHint: boolean; openWorldHint: boolean; idempotentHint?: boolean };
}

export type ToolName =
  | 'discover_competitors'
  | 'fetch_brand_ads'
  | 'teardown_brand'
  | 'compare_competitors'
  | 'diff_brand_ads'
  | 'search_profiles'
  | 'search_ads'
  | 'track_brand'
  | 'whats_new';

export const TOOL_DEFS: ToolDef[] = [
  {
    name: 'search_profiles',
    title: 'Search brand profiles',
    description:
      'Look up a brand\'s exact advertiser profiles per platform: Meta pages (page id, likes, Instagram handle), Google Ads Transparency advertisers (advertiser id, region, ads estimate), LinkedIn company pages and TikTok advertisers. Pass the ids you pick as `profiles` to teardown_brand (or `competitor_profiles` to compare_competitors) so each platform is fetched for exactly that profile instead of a name lookup.',
    schema: profileSearchInputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'discover_competitors',
    title: 'Discover competitors',
    description:
      'Finds advertisers actually running ads in your category: reads your homepage (or a niche description), plans 4 category phrases, searches the Meta and LinkedIn ad libraries for them, scores advertisers by the evidence (ads found, phrases matched, longest running), and returns up to 12 competitors — direct matches first, then adjacent/resellers — each with platforms, ads found, phrases, longest-running days, sample ad excerpts and a Meta page id for exact teardowns. Marketplaces, publishers and irrelevant results are hidden. Use this first for the "find my competitors" flow.',
    schema: discoverInputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'fetch_brand_ads',
    title: 'Fetch brand ads',
    description:
      'Fetches active ads for a brand or domain across the Meta, Google/YouTube, TikTok and LinkedIn ad libraries. Serves fresh results from the index when available (24h window; pass fresh=true to bypass) and updates it with everything it sees. Returns normalized ads ranked by longevity.',
    schema: fetchAdsInputSchema,
    annotations: { readOnlyHint: false, openWorldHint: true, idempotentHint: true },
  },
  {
    name: 'teardown_brand',
    title: 'Teardown brand',
    description:
      'Full competitor teardown: fetches ads across all platforms, ranks by longevity (longest-running active ads first), enriches the top ads (video transcripts, ad detail pages, landing-page text), analyzes each ad in parallel (hook, angle, emotional trigger, offer, CTA, landing-page promise) and synthesizes a competitor playbook with a "where to start" plan. Returns structured JSON plus Markdown.',
    schema: teardownInputSchema,
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'compare_competitors',
    title: 'Compare competitors',
    description:
      'Competitor comparison: auto-discovers 3–5 competitors from your domain (unless competitors are passed), tears each one down in parallel, and returns what competitors keep running (long-running ads built to sell vs likely brand building, and hooks with 3+ live variants), where they advertise, a side-by-side matrix of platforms, ads, hooks, selling angles, offers and formats, plus up to 5 angles worth testing (hypotheses) they may be overlooking, with a hook to test. Based on sampled competitor ads and your brand summary; it does not audit your own ads. Running time shows sustained investment, not proof of return; spend/ROAS are never invented.',
    schema: compareInputSchema,
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'diff_brand_ads',
    title: 'Diff brand ads',
    description:
      'Compares the latest stored snapshot for a brand against the previous one and lists newly launched ads and stopped ads. Run fetch_brand_ads (fresh) first to create a new snapshot.',
    schema: diffInputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'search_ads',
    title: 'Search the ad index',
    description:
      'Full-text search across every ad XrayAds has already saved, over all brands and platforms: copy, headline, AI hook/angle/offer, CTA, landing page, transcript and brand name. Costs 0 credits (reads the saved index, never an ad library or the AI). Returns compact results — brand, platform, format, days running, hook or a copy snippet, landing URL — ranked by relevance (or longest-running when the query is empty). Use it to find how brands phrase an offer ("free shipping", "money back"), which hooks run longest in a category, or every saved ad for a landing domain; run teardown_brand to add a brand that is not indexed yet.',
    schema: searchAdsInputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'track_brand',
    title: 'Track a brand',
    description:
      'Track (or untrack, with tracked=false) a brand that is already in the index. Tracked brands are re-checked by a scheduled refresh (the daily Cron job, least recently checked first, a few brands per run) — ad lists only, no AI calls — so newly launched and stopped ads show up in whats_new. Up to 10 brands can be tracked at once. Audit a brand with teardown_brand first.',
    schema: trackBrandInputSchema,
    annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'whats_new',
    title: "What's new",
    description:
      'New and stopped ads across your tracked brands (or one brand) in the last N days (default 7), read from the saved index — 0 credits. An ad counts as new when it was first seen after the brand\'s first audit and launched recently; stopped ads are ones a complete re-fetch no longer returned. Returns per-brand ad lists plus a Markdown digest.',
    schema: whatsNewInputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
];

export function getToolDef(name: string): ToolDef | undefined {
  return TOOL_DEFS.find((t) => t.name === name);
}

/* ------------------------------------------------------------------ */
/* Built-in MCP prompts                                                */
/* ------------------------------------------------------------------ */

export interface PromptDef {
  name: string;
  title: string;
  description: string;
  args: { name: string; description: string; required: boolean }[];
  build: (args: Record<string, string | undefined>) => string;
}

export const PROMPT_DEFS: PromptDef[] = [
  {
    name: 'competitor-teardown',
    title: 'Competitor teardown',
    description: 'Run a full cross-platform teardown of one competitor and get a marketer-ready brief.',
    args: [
      { name: 'brand', description: 'Competitor brand or domain, e.g. ridgelinesupply.com', required: true },
      { name: 'platforms', description: 'Optional comma-separated platforms: meta,google,tiktok,linkedin', required: false },
    ],
    build: ({ brand, platforms }) =>
      [
        `Run a full cross-platform ad teardown of **${brand ?? 'the competitor'}** using the \`teardown_brand\` tool${platforms ? ` with platforms: ${platforms}` : ''}.`,
        '',
        'Then write the brief in this order:',
        '1. **The one-sentence read** — what this brand is betting on right now.',
        '2. **Winning hooks** — the top 3 longest-running hooks, with days running and platform. Explain why each likely keeps working.',
        '3. **Offers & formats** — the core offers and dominant creative formats, with counts.',
        '4. **Patterns worth stealing** — 3 concrete, copyable moves.',
        '5. **Caveats** — which platforms returned nothing and why that may be (coverage differs by region and vertical).',
        '',
        'Only cite numbers that appear in the tool result (days running, ad counts, shares). Never invent spend, impressions, ROAS or conversions — longevity is the signal.',
      ].join('\n'),
  },
  {
    name: 'winning-hooks-brief',
    title: 'Winning hooks brief',
    description: 'Extract the longest-running hooks for one or more brands and turn them into a hook bank you can test.',
    args: [
      { name: 'brand', description: 'Competitor brand or domain', required: true },
      { name: 'niche', description: 'Optional niche or product context to adapt the hooks to', required: false },
    ],
    build: ({ brand, niche }) =>
      [
        `Use \`teardown_brand\` on **${brand ?? 'the competitor'}** and pull out every hook that has been running for 60+ days.`,
        niche ? `Then adapt each hook to this context: ${niche}.` : 'Then adapt each hook into a variant I could test for my own brand.',
        '',
        'Format the answer as a table-free list of 8–12 hook lines. For each: the original hook in quotes, days running, platform, the emotional trigger the ad analysis identified, and one rewritten variant. Keep hooks short enough to fit on a 3-second video opener.',
        'Do not fabricate metrics. If the tool returns fewer than 8 long-running hooks, say so and list what exists.',
      ].join('\n'),
  },
  {
    name: 'market-gap-scan',
    title: 'Market gap scan',
    description: 'Discover your competitors, tear them all down, and surface what they keep running, where they advertise, and angles worth testing they may be overlooking.',
    args: [
      { name: 'my_domain', description: 'Your own domain or brand', required: true },
      { name: 'competitors', description: 'Optional comma-separated competitors to skip discovery', required: false },
    ],
    build: ({ my_domain, competitors }) =>
      [
        `Run \`compare_competitors\` for **${my_domain ?? 'my brand'}**${competitors ? ` against: ${competitors}` : ' (let it auto-discover my competitors)'}.`,
        '',
        'Then present:',
        '1. **The competitive set** — who was compared and why, with ads indexed per brand.',
        '2. **Side-by-side read** — platforms active, longest-running hook, angles used, core offer and dominant format per competitor.',
        '3. **The opportunities** — each angle the competitors may be overlooking, with the evidence from the sampled ads, a hook to test, and the format to run it in. Say plainly that these are based on sampled competitor ads and the user\'s homepage summary, not on the user\'s own ads.',
        '4. **What to do this week** — rank the gaps by effort vs. likely upside and name the first creative to brief.',
        '',
        'Every claim must trace back to the tool result. Days running and ad counts are the only performance signals available; never estimate spend, ROAS or conversions.',
      ].join('\n'),
  },
];
