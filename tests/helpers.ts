import type { Ad, AdAnalysis, AdWithAnalysis } from '../src/shared/types';

/** A complete Ad with neutral defaults; tests override only the fields they care about. */
export function makeAd(overrides: Partial<Ad> & Pick<Ad, 'id'>): Ad {
  const platform = overrides.platform ?? 'meta';
  return {
    external_id: overrides.id,
    brand_id: 'brand',
    platform,
    status: 'active',
    started_at: null,
    ended_at: null,
    days_running: null,
    copy: '',
    headline: null,
    cta: null,
    landing_url: null,
    media_type: 'image',
    media_url: null,
    thumbnail_url: null,
    transcript: null,
    ad_library_url: null,
    format_detail: null,
    advertiser: null,
    advertiser_id: null,
    ...overrides,
  };
}

export function makeAnalysis(overrides: Partial<AdAnalysis> = {}): AdAnalysis {
  return {
    hook: '',
    angle: 'Unclear angle',
    emotional_trigger: 'Not clear',
    offer: 'No explicit offer',
    cta: 'No explicit CTA',
    landing_page_promise: 'Not stated in the ad',
    format: 'image',
    confidence: 'medium',
    ...overrides,
  };
}

export function makeAnalyzedAd(overrides: Partial<Ad> & Pick<Ad, 'id'>, analysis: Partial<AdAnalysis> | null): AdWithAnalysis {
  return { ...makeAd(overrides), analysis: analysis ? makeAnalysis(analysis) : null, analysis_latency_ms: null };
}

export const ids = (ads: { id: string }[]): string[] => ads.map((a) => a.id);
