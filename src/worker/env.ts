import type { RunWorkflowParams } from './runs';

export type AiProvider = 'fireworks' | 'openrouter' | 'custom';

export interface Env {
  DB: D1Database;
  /** Cloudflare Workflows binding (wrangler.jsonc → workflows). Executes durable runs. */
  RUNS: Workflow<RunWorkflowParams>;
  ASSETS?: Fetcher;
  /** Optional R2 bucket for archiving creative thumbnails. */
  MEDIA?: R2Bucket;

  DEMO_MODE?: string;
  SCRAPECREATORS_API_KEY?: string;
  SCRAPECREATORS_BASE_URL?: string;

  /**
   * AI provider for analysis + synthesis: `openrouter` (default), `fireworks`, or `custom`
   * (any OpenAI-compatible `/chat/completions` endpoint). Switching providers is one variable:
   *   AI_PROVIDER=fireworks  +  FIREWORKS_API_KEY=...   (or openrouter + OPENROUTER_API_KEY)
   */
  AI_PROVIDER?: string;
  /** Provider-agnostic overrides. When unset, the provider preset and its own key variable are used. */
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
  /** OpenRouter only: comma-separated fallback model ids tried in order if the primary model errors. */
  AI_FALLBACK_MODELS?: string;
  /** OpenRouter only: provider routing sort — throughput | latency | price (empty = OpenRouter default routing). */
  AI_PROVIDER_SORT?: string;
  FIREWORKS_API_KEY?: string;
  FIREWORKS_MODEL?: string;
  FIREWORKS_BASE_URL?: string;
  OPENROUTER_API_KEY?: string;

  AI_CONCURRENCY?: string;
  FIREWORKS_CONCURRENCY?: string;
  CACHE_TTL_HOURS?: string;
  /**
   * Public-deployment guardrails (src/worker/limits.ts). Live usage is always recorded; 0/unset = no cap.
   * LIVE_DAILY_CREDIT_LIMIT: global upper-bound ScrapeCreators credits of live work per UTC day (see OP_CREDITS).
   * LIVE_DAILY_IP_RUN_LIMIT: live run slots per IP per UTC day (audit 1, find competitors 2, comparison 4).
   * LIVE_DAILY_IP_SEARCH_LIMIT: live profile lookups + briefs per IP per UTC day.
   */
  LIVE_DAILY_CREDIT_LIMIT?: string;
  LIVE_DAILY_IP_RUN_LIMIT?: string;
  LIVE_DAILY_IP_SEARCH_LIMIT?: string;
  /** Optional owner key (secret): `x-xrayads-key: <ADMIN_KEY>` skips the per-IP and burst limits. */
  ADMIN_KEY?: string;
  /** Workers Rate Limiting bindings (wrangler.jsonc → ratelimits): per-IP burst limits on paid routes. */
  RUN_BURST?: RateLimit;
  SEARCH_BURST?: RateLimit;
  /** Cron: "1" lets the daily Cron Trigger refresh tracked brands (paid); at most TRACKED_REFRESH_MAX_BRANDS per day. */
  TRACKED_REFRESH_ENABLED?: string;
  TRACKED_REFRESH_MAX_BRANDS?: string;
  /** Optional (secret): after a tracked refresh finds changes, POST a Slack-compatible digest ({ text }) here. */
  DIGEST_WEBHOOK_URL?: string;
  /** Max external subrequests one request may plan (Workers Free: 50 per invocation; Paid: 10,000 by default). */
  SUBREQUEST_BUDGET?: string;
  /** Demo-mode simulated latency multiplier. 1 = realistic (~2–3s teardown), 0 = instant. */
  DEMO_LATENCY?: string;
}

export const AI_PRESETS: Record<Exclude<AiProvider, 'custom'>, { baseUrl: string; model: string; label: string }> = {
  fireworks: {
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    model: 'accounts/fireworks/models/deepseek-v4p1-flash-1214',
    label: 'Fireworks',
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-v4.1-flash-1214',
    label: 'OpenRouter',
  },
};

export const DEFAULT_MODEL = AI_PRESETS.openrouter.model;
export const DEFAULT_SCRAPECREATORS_BASE_URL = 'https://api.scrapecreators.com';
export const DEFAULT_CONCURRENCY = 8;
export const DEFAULT_CACHE_TTL_HOURS = 24;

/** Thrown when live mode is selected but the AI provider configuration is invalid (e.g. an unknown AI_PROVIDER). */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface RuntimeConfig {
  demoEnv: boolean;
  hasScrapeCreatorsKey: boolean;
  hasAiKey: boolean;
  /**
   * Set when the AI provider config is invalid (unknown AI_PROVIDER, custom provider without a base URL/model).
   * Live runs then fail with this message instead of silently switching providers or keys.
   */
  configError: string | undefined;
  aiProvider: AiProvider;
  /** Human-readable provider name for notices/errors (never shown in the product UI). */
  aiLabel: string;
  /** Resolved API key for the AI provider. Kept out of configSummary(). */
  aiKey: string | undefined;
  model: string;
  /** OpenRouter only: extra models tried in order after `model` when the primary errors. */
  fallbackModels: string[];
  /** OpenRouter only: provider routing sort (`throughput` | `latency` | `price`), empty = default routing. */
  providerSort: string;
  aiBaseUrl: string;
  scrapeCreatorsBaseUrl: string;
  concurrency: number;
  cacheTtlHours: number;
  /** Global daily cap in credits-worth (LIVE_DAILY_CREDIT_LIMIT); 0 = none. Enforced in limits.ts. */
  liveDailyRunLimit: number;
  demoLatency: number;
}

export function readConfig(env: Env): RuntimeConfig {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  const requested = (env.AI_PROVIDER ?? '').trim().toLowerCase() || 'openrouter';
  const known = requested === 'openrouter' || requested === 'fireworks' || requested === 'custom';
  let configError: string | undefined = known
    ? undefined
    : `AI_PROVIDER "${requested.slice(0, 40)}" is not recognised. Use openrouter, fireworks or custom.`;
  // An unknown provider resolves to no preset and no key: never guess a provider, never borrow another provider's key.
  const aiProvider: AiProvider = known ? (requested as AiProvider) : 'custom';
  const preset = aiProvider === 'custom' ? null : AI_PRESETS[aiProvider];

  // Each provider only ever sends its own key (or the explicit, provider-agnostic AI_API_KEY).
  // `custom` sends AI_API_KEY only, so a preset key is never sent to an arbitrary AI_BASE_URL.
  const aiKey = !known
    ? undefined
    : aiProvider === 'openrouter'
      ? env.AI_API_KEY || env.OPENROUTER_API_KEY
      : aiProvider === 'fireworks'
        ? env.AI_API_KEY || env.FIREWORKS_API_KEY
        : env.AI_API_KEY;

  const aiBaseUrl = !known
    ? ''
    : (env.AI_BASE_URL || (aiProvider === 'fireworks' ? env.FIREWORKS_BASE_URL : undefined) || preset?.baseUrl || '').trim().replace(/\/+$/, '');
  const model = !known ? '' : (env.AI_MODEL || (aiProvider === 'fireworks' ? env.FIREWORKS_MODEL : undefined) || preset?.model || '').trim();

  if (!configError && aiProvider === 'custom' && (!aiBaseUrl || !model)) {
    configError = 'AI_PROVIDER=custom needs AI_BASE_URL and AI_MODEL (and AI_API_KEY).';
  }
  if (!configError && aiBaseUrl && !/^https?:\/\/[^/\s]+/i.test(aiBaseUrl)) {
    configError = 'AI_BASE_URL must be an http(s) URL.';
  }
  const fallbackModels = (env.AI_FALLBACK_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m && m !== model);
  const sortRaw = (env.AI_PROVIDER_SORT || '').trim().toLowerCase();
  const providerSort = ['throughput', 'latency', 'price'].includes(sortRaw) ? sortRaw : '';

  return {
    demoEnv: (env.DEMO_MODE ?? '').toLowerCase() === 'true',
    hasScrapeCreatorsKey: Boolean(env.SCRAPECREATORS_API_KEY),
    hasAiKey: Boolean(aiKey),
    configError,
    aiProvider,
    aiLabel: preset?.label ?? 'AI',
    aiKey,
    model,
    fallbackModels,
    providerSort,
    aiBaseUrl,
    scrapeCreatorsBaseUrl: (env.SCRAPECREATORS_BASE_URL || DEFAULT_SCRAPECREATORS_BASE_URL).replace(/\/$/, ''),
    concurrency: Math.max(1, Math.min(16, Math.floor(num(env.AI_CONCURRENCY || env.FIREWORKS_CONCURRENCY, DEFAULT_CONCURRENCY)))),
    cacheTtlHours: Math.max(1, num(env.CACHE_TTL_HOURS, DEFAULT_CACHE_TTL_HOURS)),
    liveDailyRunLimit: Math.max(0, Math.floor(num(env.LIVE_DAILY_CREDIT_LIMIT, 0))),
    demoLatency: num(env.DEMO_LATENCY, 1),
  };
}

/** Live mode needs the ScrapeCreators key plus a valid AI provider config (key + base URL + model). */
export function canRunLive(cfg: RuntimeConfig): boolean {
  return !cfg.configError && cfg.hasScrapeCreatorsKey && cfg.hasAiKey && Boolean(cfg.aiBaseUrl) && Boolean(cfg.model);
}

/**
 * Demo when explicitly requested, when DEMO_MODE=true, or when keys are missing.
 * With DEMO_MODE off and an invalid AI provider config this throws a ConfigError with a clear message,
 * rather than silently serving demo data or sending a key to the wrong provider.
 */
export function isDemo(cfg: RuntimeConfig, requestedDemo?: boolean): boolean {
  if (requestedDemo) return true;
  if (cfg.demoEnv) return true;
  if (cfg.configError) throw new ConfigError(cfg.configError);
  return !canRunLive(cfg);
}
