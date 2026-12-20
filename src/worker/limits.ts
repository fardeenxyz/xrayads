/**
 * Guardrails for a public deployment: live mode spends real money (ScrapeCreators credits + AI tokens), and the
 * hosted dashboard, REST API and MCP server are open to anyone. Three layers, all skipped for demo runs:
 *
 * 1. Burst limit (Workers Rate Limiting binding, per IP, ~1 minute window) on every paid route and MCP tool.
 * 2. Per-IP daily cap (D1, `usage_counters`): audits/compares/discovers and cheap lookups have separate caps.
 * 3. Global daily cap (D1): rough credits-worth of all live work per UTC day.
 *
 * Caps 2 and 3 are claimed lazily by the engine at the first paid call of a request, so anything served from saved
 * results (reopened audits, cached ad lists, the search index) is never counted or blocked. Every live operation is
 * recorded, with or without caps. The owner bypasses 1 and 2 with `x-xrayads-key: <ADMIN_KEY>`; the daily Cron
 * Trigger runs as `system` (global cap only).
 */
import type { Env } from './env';

/** The paid operations the engine can claim. */
export type LiveOp = 'teardown' | 'ads' | 'compare' | 'discover' | 'search' | 'brief';
/** Which per-IP cap (and burst limiter) an operation counts against. */
export type LimitBucket = 'run' | 'search';

/**
 * Upper-bound ScrapeCreators credits of one live operation (AI on the default flash model costs far less), checked
 * against the global daily cap. ads ≈ 4 platforms × 2 list pages · teardown = ads + up to 14 detail/transcript
 * lookups · discover ≈ phrase searches + live-ad checks of up to 12 web finds · compare ≈ up to 6 teardowns sharing
 * one budget (+ discovery when no competitors are given) · search = one lookup per platform · brief = AI only.
 */
// Conservative upper bounds (review: an audit with enrichment can reach ~22 list + detail credits, a 5-brand compare ~110).
export const OP_CREDITS: Record<LiveOp, number> = { search: 4, brief: 1, ads: 10, teardown: 30, discover: 50, compare: 120 };
/** Per-IP "runs" an operation uses: a comparison counts as 4 audits, finding competitors as 2. */
export const OP_SLOTS: Record<LiveOp, number> = { search: 1, brief: 1, ads: 1, teardown: 1, discover: 2, compare: 4 };
const OP_BUCKET: Record<LiveOp, LimitBucket> = { search: 'search', brief: 'search', ads: 'run', teardown: 'run', discover: 'run', compare: 'run' };

/** Paid MCP / REST tools and the bucket each counts against (diff_brand_ads refetches, so it's paid too). */
const TOOL_BUCKET: Record<string, LimitBucket> = {
  search_profiles: 'search',
  discover_competitors: 'run',
  fetch_brand_ads: 'run',
  teardown_brand: 'run',
  compare_competitors: 'run',
  diff_brand_ads: 'run',
};
export function toolBucket(name: string): LimitBucket | null {
  return TOOL_BUCKET[name] ?? null;
}

/** Who is asking. `ipHash` is a salted hash of the client IP (IPv6 by /64) — the raw address is never stored. */
export interface Caller {
  kind: 'public' | 'admin' | 'system';
  ipHash: string;
}

/** Cron jobs and internal maintenance: counted toward the global cap, never per-IP or burst limited. */
export const SYSTEM_CALLER: Caller = { kind: 'system', ipHash: 'system' };
/**
 * Used when a code path forgets to pass a caller: one shared public bucket, so a missing caller can only ever
 * limit more, never less.
 */
export const UNKNOWN_CALLER: Caller = { kind: 'public', ipHash: 'unknown' };

const FREE_HINT = 'Searching the index and reopening saved audits is free. Try again tomorrow or run it locally with your own keys.';

export type LimitReason = 'burst' | 'ip_daily' | 'global_daily' | 'unavailable';

/**
 * A cap was hit (429), or usage couldn't be recorded while caps are on (503). API routes answer with `limitBody()`;
 * runs fail with the message; MCP returns it as a tool error.
 */
export class QuotaError extends Error {
  readonly status: 429 | 503;
  constructor(
    readonly reason: LimitReason,
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
    this.name = 'QuotaError';
    this.status = reason === 'unavailable' ? 503 : 429;
  }
}

export function limitBody(err: QuotaError) {
  return {
    error: err.message,
    code: err.reason,
    retry_after_seconds: err.retryAfterSeconds,
    free: ['Search the ad index (/api/search)', 'Reopen saved audits and runs', 'Demo Mode (no keys needed)', 'Self-host with your own keys'],
  };
}

export function limitHeaders(err: QuotaError): Record<string, string> {
  return { 'Retry-After': String(err.retryAfterSeconds) };
}

export type LiveClaim = { allowed: true } | { allowed: false; error: QuotaError };

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

export interface LimitConfig {
  /** Global credits-worth of live work per UTC day. 0 = no global cap (still recorded). */
  globalCredits: number;
  /** Live run slots per IP per UTC day (OP_SLOTS: audit 1, discover 2, compare 4). 0 = no cap. */
  ipRuns: number;
  /** Live profile lookups + briefs per IP per UTC day. 0 = no cap. */
  ipSearches: number;
}

export function readLimits(env: Env): LimitConfig {
  const int = (v: string | undefined): number => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  return {
    globalCredits: int(env.LIVE_DAILY_CREDIT_LIMIT),
    ipRuns: int(env.LIVE_DAILY_IP_RUN_LIMIT),
    ipSearches: int(env.LIVE_DAILY_IP_SEARCH_LIMIT),
  };
}

/* ------------------------------------------------------------------ */
/* Caller identity                                                     */
/* ------------------------------------------------------------------ */

/** IPv6 clients are keyed by their /64 (one household or VPS usually owns a whole /64). */
function ipv6Prefix64(ip: string): string {
  const bare = ip.split('%')[0]!;
  const [head = '', tail] = bare.split('::');
  const h = head ? head.split(':') : [];
  const t = tail === undefined ? [] : tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0');
  const groups = [...h, ...fill, ...t];
  return `${groups
    .slice(0, 4)
    .map((g) => (g || '0').toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/** CF-Connecting-IP is set by Cloudflare's edge (a client can't forge it on a Workers route). */
export function clientIpKey(req: Request): string {
  const raw = (req.headers.get('cf-connecting-ip') ?? '').trim();
  if (!raw) return 'unknown';
  return raw.includes(':') ? ipv6Prefix64(raw) : raw;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

const toHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Constant-time check of the owner key (both sides hashed first, so lengths never leak either). */
async function isAdminKey(provided: string | null | undefined, env: Env): Promise<boolean> {
  const expected = env.ADMIN_KEY?.trim();
  const got = provided?.trim();
  if (!expected || !got) return false;
  const [a, b] = await Promise.all([sha256(got), sha256(expected)]);
  const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual?: (x: ArrayBufferView, y: ArrayBufferView) => boolean };
  if (typeof subtle.timingSafeEqual === 'function') return subtle.timingSafeEqual(a, b);
  // Outside Workers (tests, Node): same-length digests, compared without an early exit.
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function callerFromRequest(req: Request, env: Env): Promise<Caller> {
  const ip = clientIpKey(req);
  // Salted with the owner key when one is set, so stored hashes can't be reversed by enumerating IPv4.
  const ipHash = toHex(await sha256(`xrayads-ip:v1:${env.ADMIN_KEY ?? ''}:${ip}`)).slice(0, 32);
  const admin = await isAdminKey(req.headers.get('x-xrayads-key'), env);
  return { kind: admin ? 'admin' : 'public', ipHash };
}

/** Plain JSON for storing a caller with a durable run (the Workflow has no request). */
export function parseCaller(value: unknown): Caller {
  if (value && typeof value === 'object') {
    const v = value as Partial<Caller>;
    if ((v.kind === 'public' || v.kind === 'admin' || v.kind === 'system') && typeof v.ipHash === 'string' && v.ipHash) {
      return { kind: v.kind, ipHash: v.ipHash.slice(0, 64) };
    }
  }
  return UNKNOWN_CALLER;
}

/* ------------------------------------------------------------------ */
/* Burst limit (Workers Rate Limiting binding)                         */
/* ------------------------------------------------------------------ */

const BURST_MESSAGE = 'Too many live requests in a short time. Wait a minute, then try again. Searching the index and reopening saved audits is free.';

/** Short-window limit for paid routes. Returns the error to send, or null. Fails open if the binding is missing. */
export async function checkBurst(env: Env, caller: Caller, bucket: LimitBucket): Promise<QuotaError | null> {
  if (caller.kind !== 'public') return null;
  const limiter = bucket === 'run' ? env.RUN_BURST : env.SEARCH_BURST;
  if (!limiter) return null;
  try {
    const { success } = await limiter.limit({ key: `${bucket}:${caller.ipHash}` });
    return success ? null : new QuotaError('burst', BURST_MESSAGE, 60);
  } catch (err) {
    console.error('[xrayads] rate limiter unavailable', err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Daily caps (D1)                                                     */
/* ------------------------------------------------------------------ */

const utcDay = (ms = Date.now()): string => new Date(ms).toISOString().slice(0, 10);

function secondsUntilUtcMidnight(ms = Date.now()): number {
  const d = new Date(ms);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - ms) / 1000));
}

function ipLimitError(bucket: LimitBucket, cap: number): QuotaError {
  const what =
    bucket === 'run'
      ? `${cap} live runs from your network (an audit counts as 1, finding competitors as 2, a comparison as 4)`
      : `${cap} live profile lookups and briefs from your network`;
  return new QuotaError('ip_daily', `You've used today's ${what}. ${FREE_HINT}`, secondsUntilUtcMidnight());
}

function globalLimitError(): QuotaError {
  return new QuotaError('global_daily', `The public demo has used up today's live budget. ${FREE_HINT}`, secondsUntilUtcMidnight());
}

function unavailableError(): QuotaError {
  return new QuotaError('unavailable', "Live runs are paused for a moment: today's usage couldn't be checked. Searching the index and reopening saved audits still work. Try again shortly.", 60);
}

/**
 * Add `units` and `ops` to (day, scope) — only if the capped column stays within `cap` (0 = no cap).
 * One statement, so concurrent claims can't both slip under the cap. Returns false when the cap would be exceeded
 * (the conditional insert/update touches nothing, so RETURNING yields no row).
 */
async function bump(db: D1Database, day: string, scope: string, units: number, ops: number, capOn: 'units' | 'ops', cap: number, at: string): Promise<boolean> {
  const step = capOn === 'units' ? units : ops;
  const row = await db
    .prepare(
      `INSERT INTO usage_counters (day, scope, units, ops, updated_at)
       SELECT ?1, ?2, ?3, ?7, ?4 WHERE ?5 <= 0 OR ?6 <= ?5
       ON CONFLICT(day, scope) DO UPDATE SET units = usage_counters.units + excluded.units, ops = usage_counters.ops + excluded.ops, updated_at = excluded.updated_at
       WHERE ?5 <= 0 OR usage_counters.${capOn} + ?6 <= ?5
       RETURNING ops`,
    )
    .bind(day, scope, units, at, cap, step, ops)
    .first<{ ops: number }>();
  return row != null;
}

async function refund(db: D1Database, day: string, scope: string, units: number, ops: number): Promise<void> {
  await db
    .prepare('UPDATE usage_counters SET units = MAX(0, units - ?3), ops = MAX(0, ops - ?4) WHERE day = ?1 AND scope = ?2')
    .bind(day, scope, units, ops)
    .run();
}

const anyCap = (l: LimitConfig): boolean => l.globalCredits > 0 || l.ipRuns > 0 || l.ipSearches > 0;

/**
 * Claim one live operation: per-IP cap (public callers, in run slots), then the global cap (in credits), then an
 * uncapped per-op tally. If the counters can't be written while any cap is configured, the claim fails closed
 * (503) — an unapplied migration or a D1 outage must never mean unmetered spend. With no caps it is allowed.
 */
export async function claimLiveOp(env: Env, caller: Caller, op: LiveOp): Promise<LiveClaim> {
  const db = env.DB;
  const limits = readLimits(env);
  const units = OP_CREDITS[op];
  const slots = OP_SLOTS[op];
  const bucket = OP_BUCKET[op];
  const day = utcDay();
  const at = new Date().toISOString();
  let ipScope: string | null = null;
  try {
    if (caller.kind === 'public') {
      const cap = bucket === 'run' ? limits.ipRuns : limits.ipSearches;
      if (!(await bump(db, day, `ip:${caller.ipHash}:${bucket}`, units, slots, 'ops', cap, at))) return { allowed: false, error: ipLimitError(bucket, cap) };
      ipScope = `ip:${caller.ipHash}:${bucket}`;
    }
    if (!(await bump(db, day, 'global', units, 1, 'units', limits.globalCredits, at))) {
      if (ipScope) await refund(db, day, ipScope, units, slots).catch(() => {});
      return { allowed: false, error: globalLimitError() };
    }
    await bump(db, day, `op:${op}:${caller.kind}`, units, 1, 'ops', 0, at).catch(() => {});
    return { allowed: true };
  } catch (err) {
    if (anyCap(limits)) {
      console.error('[xrayads] usage claim failed: refusing the live call (caps are on)', err);
      // The per-IP slots were taken but the call won't run: give them back (best effort).
      if (ipScope) await refund(db, day, ipScope, units, slots).catch(() => {});
      return { allowed: false, error: unavailableError() };
    }
    console.error('[xrayads] usage claim failed (no caps configured, allowing)', err);
    return { allowed: true };
  }
}

/**
 * Read-only: would a claim for `op` be refused right now? Lets POST /api/runs answer 429 at once instead of
 * starting a Workflow that fails on its first paid call. The engine's claim stays the source of truth.
 */
export async function peekLiveOp(env: Env, caller: Caller, op: LiveOp): Promise<QuotaError | null> {
  const limits = readLimits(env);
  const bucket = OP_BUCKET[op];
  const ipCap = caller.kind === 'public' ? (bucket === 'run' ? limits.ipRuns : limits.ipSearches) : 0;
  if (ipCap <= 0 && limits.globalCredits <= 0) return null;
  const day = utcDay();
  try {
    const { results } = await env.DB.prepare('SELECT scope, units, ops FROM usage_counters WHERE day = ?1 AND scope IN (?2, ?3)')
      .bind(day, 'global', `ip:${caller.ipHash}:${bucket}`)
      .all<{ scope: string; units: number; ops: number }>();
    const rows = new Map((results ?? []).map((r) => [r.scope, r]));
    if (ipCap > 0 && (rows.get(`ip:${caller.ipHash}:${bucket}`)?.ops ?? 0) + OP_SLOTS[op] > ipCap) return ipLimitError(bucket, ipCap);
    if (limits.globalCredits > 0 && (rows.get('global')?.units ?? 0) + OP_CREDITS[op] > limits.globalCredits) return globalLimitError();
    return null;
  } catch {
    return null;
  }
}
