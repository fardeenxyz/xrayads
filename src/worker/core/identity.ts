/**
 * Brand identity for name-based ad-library lookups.
 *
 * Meta (company name), LinkedIn (company search) and TikTok (advertiser name) resolve names loosely: "Modal"
 * came back as "Moda Latina" on Meta and as two unrelated companies called MODAL / Modality on LinkedIn. Names
 * alone can't tell companies apart, so the brand's website is the anchor (the approach company-data providers
 * use: match on domain, fall back to name only when there's no domain evidence):
 *  1. Ads are grouped by advertiser (Meta page, LinkedIn company page, TikTok business id).
 *  2. A group is the brand when one of its ads lands on the brand's registrable domain — then the whole group
 *     counts (many LinkedIn/TikTok ads carry no link).
 *  3. Only if no group is confirmed by domain: the ONE group whose name core equals the brand's (and, when the
 *     brand's website is known, none of whose ads point at another website) is accepted. Two or more namesakes
 *     are ambiguous: none is kept — the user picks the exact profile instead.
 *  4. Everything else is someone else's ads and is dropped.
 * Ads without an advertiser id can't be grouped reliably, so each of those must prove itself (its own link).
 * Profiles picked in the profile search are exact ids and skip this check.
 */
import type { Ad } from '../../shared/types';
import { firstPartyDomain } from './scrapecreators';

/** Company-name core: lowercase alphanumerics, minus a trailing legal/generic suffix ("Fireworks AI, Inc." → fireworks). */
export function coreName(name: string | null | undefined): string {
  const words = (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  while (words.length > 1 && /^(inc|llc|ltd|limited|co|corp|corporation|gmbh|plc|sa|bv|pty|labs?|hq|ai|io|app|technologies|technology|software|official|team|group|global)$/.test(words[words.length - 1]!)) words.pop();
  return words.join('');
}

export interface BrandAnchor {
  /** Registrable domain of the brand's website, when known. */
  domain: string | null;
  name: string;
}

export interface IdentityCheck {
  ads: Ad[];
  /** Ads dropped because they belong to another advertiser. */
  dropped: number;
  /** How the kept ads were confirmed. */
  matchedBy: 'domain' | 'name' | null;
}

export function keepBrandAds(ads: Ad[], brand: BrandAnchor): IdentityCheck {
  if (ads.length === 0) return { ads, dropped: 0, matchedBy: null };
  const brandCore = coreName(brand.name);
  const groups = new Map<string, Ad[]>();
  for (const ad of ads) {
    const key = ad.advertiser_id ? `id:${ad.advertiser_id}` : `name:${coreName(ad.advertiser)}`;
    const list = groups.get(key);
    if (list) list.push(ad);
    else groups.set(key, [ad]);
  }
  const landsOnBrand = (a: Ad): boolean => !!brand.domain && firstPartyDomain(a.landing_url) === brand.domain;
  const summary = [...groups.entries()].map(([key, groupAds]) => {
    // Without an advertiser id the group may merge namesakes: only ads that link to the brand's site count.
    const list = key.startsWith('id:') ? groupAds : groupAds.filter(landsOnBrand);
    const domains = new Set(groupAds.map((a) => firstPartyDomain(a.landing_url)).filter((d): d is string => !!d));
    return {
      list,
      domainOk: list.some(landsOnBrand),
      nameOk: brandCore.length > 0 && groupAds.some((a) => coreName(a.advertiser) === brandCore),
      // Another website only contradicts the match when we know the brand's own website.
      otherSite: !!brand.domain && [...domains].some((d) => d !== brand.domain),
      hasId: key.startsWith('id:'),
    };
  });
  const byDomain = summary.filter((g) => g.domainOk);
  const byName = summary.filter((g) => g.hasId && g.nameOk && !g.otherSite);
  // Several advertisers sharing the brand's exact name, none confirmed by website: ambiguous, keep none.
  const kept = byDomain.length > 0 ? byDomain : byName.length === 1 ? byName : [];
  const out = kept.flatMap((g) => g.list);
  return { ads: out, dropped: ads.length - out.length, matchedBy: out.length === 0 ? null : byDomain.length > 0 ? 'domain' : 'name' };
}
