import type { MediaType, Platform } from '../../../shared/types';

/**
 * Demo fixtures — pre-seeded, realistic, multi-platform ad teardowns so judges and
 * visitors can experience the full product with zero API keys.
 *
 * Everything here is illustrative: the brands are fictional, the ad copy is written
 * for the demo, and every number (days running, ad counts) is internally consistent.
 * No spend, impressions, ROAS or conversions are claimed.
 */

export interface DemoSeed {
  p: Platform;
  f: MediaType;
  /** Days the ad has been running, as of "now" when the fixture is built. */
  d: number;
  /** Primary ad copy. */
  copy: string;
  /** Creative headline / poster text shown on the ad card. */
  h: string;
  /** Headline field (Meta title / Google advertiser). Defaults to h. */
  title?: string;
  cta: string;
  /** Landing page path appended to the brand domain. */
  lp: string;
  /** Human format detail, e.g. "Video · 0:22". */
  fmt: string;
  tr?: string;
  /** [hook, angle, emotional_trigger, offer, landing_page_promise, format] */
  a: [string, string, string, string, string, string];
}

export interface DemoBrandDef {
  id: string;
  query: string;
  name: string;
  domain: string;
  category: string;
  aliases: string[];
  seeds: DemoSeed[];
  playbook: { headline: string; summary: string; plays: string[] };
}
