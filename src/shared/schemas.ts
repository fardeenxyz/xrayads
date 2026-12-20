import { z } from 'zod';
import { cleanHook } from './format';

/** The most ads a teardown returns when the whole fetched list is asked for (`include_all_ads`). */
export const GRID_MAX_ADS = 120;

export const platformSchema = z.enum(['meta', 'google', 'tiktok', 'linkedin']);

/* ------------------------------------------------------------------ */
/* Tool inputs (shared by MCP and REST)                           */
/* ------------------------------------------------------------------ */

export const discoverInputSchema = z.object({
  domain_or_niche: z
    .string()
    .min(2)
    .describe('Your own domain (e.g. "northroot.com") or a short niche description (e.g. "daily greens powder for busy professionals").'),
  country: z.string().optional().describe('Two-letter country code (e.g. "US", "GB") or "ALL". Defaults to ALL.'),
  platforms: z
    .array(platformSchema)
    .optional()
    .describe('Where to look for advertisers: meta and/or linkedin (the ad libraries with keyword search). Defaults to both.'),
  fresh: z.boolean().optional().describe('Skip saved discovery results (kept for 24 hours).'),
});

export const fetchAdsInputSchema = z.object({
  brand_or_domain: z.string().min(1).describe('Competitor brand name or domain, e.g. "Ridge" or "ridgelinesupply.com".'),
  platforms: z
    .array(platformSchema)
    .optional()
    .describe('Platforms to query. Defaults to all four: meta, google, tiktok, linkedin.'),
  country: z.string().optional().describe('Two-letter country code (e.g. "US", "GB") or "ALL". Defaults to ALL.'),
  limit: z.number().int().min(1).max(100).optional().describe('Maximum ads per platform (default 25).'),
  fresh: z.boolean().optional().describe('Skip saved results (kept for 24 hours) and fetch live.'),
});

/** An exact platform profile picked in the profile search (see GET /api/profiles/search). */
export const profileRefSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
});
export const brandProfilesSchema = z
  .object({ meta: profileRefSchema, google: profileRefSchema, linkedin: profileRefSchema, tiktok: profileRefSchema })
  .partial()
  .describe('Exact profiles per platform (from the profile search): Meta page id, Google advertiser id, LinkedIn company id, TikTok advertiser id. Platforms left out are looked up by domain or name.');

export const profileSearchInputSchema = z.object({
  query: z.string().trim().min(2).max(80).describe('Brand or company name to look up, e.g. "Baseten".'),
  country: z.string().optional().describe('Two-letter country code or "ALL" (Google and TikTok search by region).'),
  platforms: z.array(platformSchema).optional().describe('Platforms to search. Defaults to all four.'),
  fresh: z.boolean().optional().describe('Skip saved search results.'),
});

export const teardownInputSchema = z.object({
  brand_or_domain: z.string().min(1).describe('Competitor brand name or domain, e.g. "ridgelinesupply.com".'),
  platforms: z.array(platformSchema).optional().describe('Platforms to include. Defaults to all four.'),
  max_ads: z
    .number()
    .int()
    .min(3)
    .max(60)
    .optional()
    .describe('How many ads to analyze (default 24), sampled evenly across platforms, longest-running first. Capped to what fits in one run\'s request limit.'),
  country: z.string().optional().describe('Two-letter country code or "ALL".'),
  fresh: z.boolean().optional().describe('Refetch ads live instead of serving the saved index (kept 24 hours). Ads already broken down keep their breakdowns; only new ads are analyzed.'),
  reanalyze: z.boolean().optional().describe('Also redo every saved ad breakdown and the playbook (paid AI calls). Use when the analysis itself looks wrong.'),
  profiles: brandProfilesSchema.optional(),
  include_all_ads: z
    .boolean()
    .optional()
    .describe(`Return every fetched ad (up to ${GRID_MAX_ADS}), not only the analyzed sample. Ads outside the sample have no breakdown. Larger response.`),
});

export const compareInputSchema = z.object({
  my_domain: z.string().min(2).describe('Your own domain or brand, e.g. "northroot.com".'),
  competitors: z
    .array(z.string().min(1))
    .optional()
    .describe('Competitor domains or names. Omit to auto-discover 3–5 direct competitors from your site.'),
  platforms: z.array(platformSchema).optional().describe('Platforms to include. Defaults to all four.'),
  max_ads: z
    .number()
    .int()
    .min(3)
    .max(40)
    .optional()
    .describe('Top ads analyzed per competitor (default 16). Capped to what fits in one run\'s request limit.'),
  country: z.string().optional().describe('Two-letter country code (e.g. "US", "GB") or "ALL". Applies to every competitor. Defaults to ALL.'),
  discovery_run_id: z.string().optional().describe('Id of the discover run whose candidates were picked — restores each competitor\'s name and Meta page id for exact teardowns.'),
  competitor_profiles: z
    .record(z.string(), brandProfilesSchema)
    .optional()
    .describe('Exact profiles per competitor, keyed by the competitor exactly as listed in `competitors`.'),
  fresh: z.boolean().optional().describe('Refetch ads and rediscover instead of serving saved results. Saved ad breakdowns are kept.'),
  reanalyze: z.boolean().optional().describe('Also redo saved ad breakdowns and playbooks (paid AI calls).'),
});

export const diffInputSchema = z.object({
  brand_or_domain: z.string().min(1).describe('Brand or domain whose latest two snapshots should be compared.'),
  country: z
    .string()
    .optional()
    .describe('Two-letter country code or "ALL". Compares snapshots taken for that country; defaults to the most recent snapshot\'s country.'),
  fresh: z.boolean().optional().describe('Fetch a new snapshot before diffing.'),
});

export const trackBrandInputSchema = z.object({
  brand_or_domain: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('A brand already in the index (audit it first with teardown_brand or fetch_brand_ads), as its name or domain, e.g. "ridgelinesupply.com".'),
  tracked: z.boolean().optional().describe('true (default) to track: the scheduled refresh re-checks its ad lists for new and stopped ads, no AI calls. false to stop tracking.'),
});

export const whatsNewInputSchema = z.object({
  days: z.number().int().min(1).max(30).optional().describe('Look-back window in days (default 7).'),
  brand_or_domain: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Only this brand (tracked or not). Omit for every tracked brand.'),
});

export type TrackBrandInput = z.infer<typeof trackBrandInputSchema>;
export type WhatsNewInput = z.infer<typeof whatsNewInputSchema>;

export type DiscoverInput = z.infer<typeof discoverInputSchema>;
export type FetchAdsInput = z.infer<typeof fetchAdsInputSchema>;
export type TeardownInput = z.infer<typeof teardownInputSchema>;
export type CompareInput = z.infer<typeof compareInputSchema>;
export type DiffInput = z.infer<typeof diffInputSchema>;

/* ------------------------------------------------------------------ */
/* Structured AI outputs (validated, never trusted blindly)            */
/* ------------------------------------------------------------------ */

const str = (fallback = 'Not stated') => z.string().catch(fallback).default(fallback);
/** A hook as plain text: no wrapping quotes, and "" (not a placeholder like "Not stated") when the ad has none. */
const hookStr = () => z.string().catch('').default('').transform(cleanHook);

export const adAnalysisSchema = z.object({
  hook: hookStr(),
  angle: str('Unclear angle'),
  emotional_trigger: str('Not clear'),
  offer: str('No explicit offer'),
  cta: str('No explicit CTA'),
  landing_page_promise: str('Not stated in the ad'),
  format: str('unknown'),
  confidence: z.enum(['high', 'medium', 'low']).catch('medium').default('medium'),
});

export const playbookSynthesisSchema = z.object({
  headline: str('What this competitor is betting on'),
  summary: str(''),
  top_hooks: z
    .array(
      z.object({
        hook: hookStr(),
        ad_id: z.string().nullable().catch(null).default(null),
        reason: str(''),
      }),
    )
    .catch([])
    .default([]),
  offers: z.array(str()).catch([]).default([]),
  plays: z.array(str()).catch([]).default([]),
});

/** One saved ad as sent to the brief writer: only what the model needs to read, capped. */
const capped = (n: number) => z.string().catch('').default('').transform((v) => v.slice(0, n));

export const briefAdSchema = z.object({
  id: z.string().catch('').default('').transform((v) => v.slice(0, 160)),
  brand: capped(120),
  platform: capped(20),
  format: capped(120),
  headline: z.string().nullable().catch(null).default(null).transform((v) => (v == null ? null : v.slice(0, 400))),
  copy: capped(2500),
  hook: capped(300),
  angle: capped(300),
  offer: capped(300),
  cta: capped(200),
  days_running: z.number().nullable().catch(null).default(null),
});

export const briefInputSchema = z.object({
  ads: z.array(briefAdSchema).min(1).max(30),
  demo: z.boolean().optional(),
});

export const briefAiSchema = z
  .object({
    headline: str(''),
    summary: str(''),
    hooks: z
      .array(z.object({ hook: str(''), why: str('') }).catch({ hook: '', why: '' }))
      .catch([])
      .default([]),
    angles: z.array(str('')).catch([]).default([]),
    tests: z
      .array(z.object({ hook: str(''), format: str(''), why: str('') }).catch({ hook: '', format: '', why: '' }))
      .catch([])
      .default([]),
  })
  // An empty object parses with defaults; a real brief must say something, or the reply goes back for repair.
  .refine((b) => Boolean(b.headline.trim() || b.summary.trim()) || b.hooks.some((h) => h.hook.trim()) || b.tests.some((t) => t.hook.trim()), {
    message: 'brief is empty: give a headline, summary, hooks or tests',
  });

/** Bumped when the gap prompt changes; part of the gap cache key and compare run key. */
export const GAPS_PROMPT_VERSION = 'g5';

export const gapsSchema = z.object({
  gaps: z
    .array(
      z.object({
        title: str('Angle to consider'),
        why_open: str(''),
        hook_to_test: str(''),
        format: str(''),
        evidence: str(''),
      }),
    )
    .catch([])
    .default([]),
});

export const brandSummarySchema = z.object({
  product: str(''),
  target_buyer: str(''),
  value_prop: str(''),
});

/** summarizeBrand accepts the summary flat or nested under `brand_summary`. */
export const brandSummaryResponseSchema = z.object({
  brand_summary: brandSummarySchema.optional(),
  product: str(''),
  target_buyer: str(''),
  value_prop: str(''),
});

/** Search planner: the brand summary plus the category phrases a buyer would type into an ad library. */
export const searchPlanSchema = z.object({
  brand_summary: brandSummarySchema,
  business_type: z.enum(['b2c', 'b2b', 'mixed']).catch('b2c').default('b2c'),
  language: str('en'),
  phrases: z
    .array(z.string())
    .catch([])
    .default([]),
});

/** Evidence classifier: the model only classifies candidate ids and cites ad ids it was shown. */
export const classifyAiSchema = z.object({
  picks: z
    .array(
      z
        .object({
          id: str(''),
          // Anything outside the known labels becomes "invalid": the candidate stays unclassified and the
          // repair call asks again, instead of being silently hidden as "irrelevant".
          match: z.enum(['direct', 'adjacent', 'reseller', 'marketplace', 'publisher', 'irrelevant', 'invalid']).catch('invalid').default('invalid'),
          confidence: z.enum(['high', 'medium', 'low']).catch('low').default('low'),
          supporting_ad_ids: z
            .array(z.string())
            .catch([])
            .default([]),
        })
        // One malformed member must not collapse the whole array.
        .catch({ id: '', match: 'invalid' as const, confidence: 'low' as const, supporting_ad_ids: [] }),
    )
    .catch([])
    .default([]),
});

/** Competitors named by the web-grounded call. Malformed members are dropped, never fatal. */
export const webCompetitorsSchema = z.object({
  competitors: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(80),
          domain: z.string().trim().min(3).max(120),
          relation: z.enum(['direct', 'adjacent']).catch('adjacent').default('adjacent'),
          why: z.string().catch('').default('').transform((v) => v.trim().slice(0, 200)),
          source_urls: z.array(z.string()).catch([]).default([]),
        })
        .nullable()
        .catch(null),
    )
    .catch([])
    .default([])
    .transform((list) => list.filter((c): c is NonNullable<typeof c> => c !== null)),
});

export type WebCompetitorsAi = z.infer<typeof webCompetitorsSchema>;
export type PlaybookSynthesis = z.infer<typeof playbookSynthesisSchema>;
export type ProfileSearchInput = z.infer<typeof profileSearchInputSchema>;
export type BriefInput = z.infer<typeof briefInputSchema>;
export type GapsAi = z.infer<typeof gapsSchema>;
export type SearchPlanAi = z.infer<typeof searchPlanSchema>;
export type ClassifyAi = z.infer<typeof classifyAiSchema>;

/* ------------------------------------------------------------------ */
/* Index search (GET /api/search, MCP search_ads)                      */
/* ------------------------------------------------------------------ */

/** The most results one search page returns. */
export const SEARCH_MAX_LIMIT = 60;

export const searchAdsInputSchema = z.object({
  query: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe('Words to find in saved ads: copy, headline, AI hook/angle/offer, CTA, landing page, transcript or brand name. Quote a phrase for an exact match ("free shipping"). Leave empty to list the longest-running ads in the index.'),
  platform: platformSchema.optional().describe('Only ads from this platform.'),
  format: z.enum(['video', 'image', 'carousel', 'text']).optional().describe('Only ads in this creative format.'),
  active_only: z.boolean().optional().describe('Only ads still running when they were last fetched.'),
  sort: z
    .enum(['relevance', 'longest', 'newest'])
    .optional()
    .describe('relevance (default with a query), longest (longest-running first; default without one) or newest (latest launch first).'),
  limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`Results per page, 1–${SEARCH_MAX_LIMIT} (default 24).`),
  offset: z.number().int().min(0).max(5000).optional().describe('Results to skip, for paging (default 0).'),
});

export type SearchAdsInput = z.infer<typeof searchAdsInputSchema>;
