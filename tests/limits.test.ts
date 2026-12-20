import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/worker/env';
import { callerFromRequest, claimLiveOp, clientIpKey, parseCaller, peekLiveOp, QuotaError, readLimits, SYSTEM_CALLER, toolBucket, type Caller } from '../src/worker/limits';
import { EXPIRED_RUN_MESSAGE, pruneOldData } from '../src/worker/maintenance';

/** Just enough of D1 over node:sqlite to run the real SQL from limits.ts and maintenance.ts. */
function fakeD1(migrations: string[]): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  for (const file of migrations) raw.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind: (...args: unknown[]) => {
        params = args;
        return stmt;
      },
      first: async <T>() => (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null,
      all: async <T>() => ({ results: raw.prepare(sql).all(...(params as never[])) as T[] }),
      run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...(params as never[])).changes) } }),
    };
    return stmt;
  };
  return { db: { prepare } as unknown as D1Database, raw };
}

const envWith = (db: D1Database, vars: Partial<Env> = {}): Env => ({ DB: db, ...vars }) as Env;
const req = (ip: string, headers: Record<string, string> = {}) => new Request('https://x.test/api/runs', { headers: { 'cf-connecting-ip': ip, ...headers } });
const pub = (ipHash: string): Caller => ({ kind: 'public', ipHash });

describe('limit config + caller identity', () => {
  it('parses caps: positive integers only, anything else means no cap', () => {
    expect(readLimits({ LIVE_DAILY_CREDIT_LIMIT: '600.9', LIVE_DAILY_IP_RUN_LIMIT: '12', LIVE_DAILY_IP_SEARCH_LIMIT: '-3' } as Env)).toEqual({ globalCredits: 600, ipRuns: 12, ipSearches: 0 });
    expect(readLimits({} as Env)).toEqual({ globalCredits: 0, ipRuns: 0, ipSearches: 0 });
  });

  it('keys IPv4 by address and IPv6 by /64', () => {
    expect(clientIpKey(req('203.0.113.9'))).toBe('203.0.113.9');
    expect(clientIpKey(req('2001:DB8:abcd:0012:1:2:3:4'))).toBe('2001:db8:abcd:12::/64');
    expect(clientIpKey(req('2001:db8::1'))).toBe('2001:db8:0:0::/64');
    expect(clientIpKey(new Request('https://x.test/'))).toBe('unknown');
  });

  it('hashes the IP (same /64 → same caller) and recognises only the exact owner key', async () => {
    const env = { ADMIN_KEY: 'owner-key-123' } as Env;
    const a = await callerFromRequest(req('2001:db8:1:2::aaaa'), env);
    const b = await callerFromRequest(req('2001:db8:1:2::bbbb'), env);
    expect(a).toEqual(b);
    expect(a.kind).toBe('public');
    expect(a.ipHash).toMatch(/^[0-9a-f]{32}$/);
    expect((await callerFromRequest(req('1.2.3.4', { 'x-xrayads-key': 'owner-key-123' }), env)).kind).toBe('admin');
    expect((await callerFromRequest(req('1.2.3.4', { 'x-xrayads-key': 'owner-key-12' }), env)).kind).toBe('public');
    expect((await callerFromRequest(req('1.2.3.4', { 'x-xrayads-key': 'anything' }), {} as Env)).kind).toBe('public');
  });

  it('restores stored callers safely and maps paid tools to buckets', () => {
    expect(parseCaller({ kind: 'admin', ipHash: 'abc' })).toEqual({ kind: 'admin', ipHash: 'abc' });
    expect(parseCaller({ kind: 'root', ipHash: 'abc' }).kind).toBe('public');
    expect(parseCaller(undefined)).toEqual({ kind: 'public', ipHash: 'unknown' });
    expect(toolBucket('teardown_brand')).toBe('run');
    expect(toolBucket('search_profiles')).toBe('search');
    expect(toolBucket('search_ads')).toBeNull();
  });
});

describe('daily caps (D1)', () => {
  it('records usage even with no caps set', async () => {
    const { db, raw } = fakeD1(['0010_usage_limits.sql']);
    expect((await claimLiveOp(envWith(db), pub('ip1'), 'teardown')).allowed).toBe(true);
    const rows = raw.prepare('SELECT scope, units, ops FROM usage_counters ORDER BY scope').all();
    expect(rows.map((r) => [r.scope, r.units, r.ops])).toEqual([
      ['global', 30, 1],
      ['ip:ip1:run', 30, 1],
      ['op:teardown:public', 30, 1],
    ]);
  });

  it('enforces the per-IP cap in run slots per bucket; the owner and the cron skip it', async () => {
    const { db } = fakeD1(['0010_usage_limits.sql']);
    const env = envWith(db, { LIVE_DAILY_IP_RUN_LIMIT: '6', LIVE_DAILY_IP_SEARCH_LIMIT: '1' });
    expect((await claimLiveOp(env, pub('ip1'), 'teardown')).allowed).toBe(true); // 1 slot
    expect((await claimLiveOp(env, pub('ip1'), 'compare')).allowed).toBe(true); // +4 = 5
    const discover = await claimLiveOp(env, pub('ip1'), 'discover'); // +2 = 7 > 6
    expect(discover.allowed).toBe(false);
    if (!discover.allowed) {
      expect(discover.error).toBeInstanceOf(QuotaError);
      expect(discover.error.reason).toBe('ip_daily');
      expect(discover.error.status).toBe(429);
      expect(discover.error.message).toMatch(/reopening saved audits is free/);
    }
    expect(await peekLiveOp(env, pub('ip1'), 'discover')).toBeInstanceOf(QuotaError);
    expect(await peekLiveOp(env, pub('ip1'), 'teardown')).toBeNull(); // 6 ≤ 6
    expect((await claimLiveOp(env, pub('ip1'), 'teardown')).allowed).toBe(true);
    expect((await claimLiveOp(env, pub('ip1'), 'teardown')).allowed).toBe(false);
    expect((await claimLiveOp(env, pub('ip1'), 'search')).allowed).toBe(true); // separate bucket
    expect((await claimLiveOp(env, pub('ip2'), 'teardown')).allowed).toBe(true); // separate network
    expect((await claimLiveOp(env, { kind: 'admin', ipHash: 'ip1' }, 'teardown')).allowed).toBe(true);
    expect((await claimLiveOp(env, SYSTEM_CALLER, 'teardown')).allowed).toBe(true);
  });

  it('enforces the global credit cap by weight and refunds the per-IP claim it denied', async () => {
    const { db, raw } = fakeD1(['0010_usage_limits.sql']);
    const env = envWith(db, { LIVE_DAILY_CREDIT_LIMIT: '160', LIVE_DAILY_IP_RUN_LIMIT: '20' });
    expect((await claimLiveOp(env, pub('a'), 'compare')).allowed).toBe(true); // 120
    const big = await claimLiveOp(env, pub('b'), 'compare'); // 240 > 160
    expect(big.allowed).toBe(false);
    if (!big.allowed) expect(big.error.reason).toBe('global_daily');
    expect(raw.prepare("SELECT ops, units FROM usage_counters WHERE scope = 'ip:b:run'").get()).toEqual({ ops: 0, units: 0 });
    expect((await claimLiveOp(env, pub('b'), 'teardown')).allowed).toBe(true); // 150 ≤ 160
    expect((await claimLiveOp(env, { kind: 'admin', ipHash: 'x' }, 'teardown')).allowed).toBe(false); // 180: the owner still respects the global cap
    expect((await peekLiveOp(env, pub('c'), 'teardown'))?.reason).toBe('global_daily');
  });

  it('fails closed when usage cannot be recorded while caps are on (e.g. migration 0010 not applied)', async () => {
    const { db } = fakeD1([]);
    const capped = await claimLiveOp(envWith(db, { LIVE_DAILY_IP_RUN_LIMIT: '12' }), pub('a'), 'teardown');
    expect(capped.allowed).toBe(false);
    if (!capped.allowed) {
      expect(capped.error.reason).toBe('unavailable');
      expect(capped.error.status).toBe(503);
    }
    expect((await claimLiveOp(envWith(db), pub('a'), 'teardown')).allowed).toBe(true); // no caps: self-hosted, allowed
  });
});

describe('retention (pruneOldData)', () => {
  it('deletes only data past its retention', async () => {
    const { db, raw } = fakeD1(['0001_init.sql', '0004_runs.sql', '0010_usage_limits.sql']);
    const now = Date.parse('2026-12-20T12:00:00Z');
    const day = 86_400_000;
    const addRun = (id: string, ageDays: number, status = 'done') => {
      const t = now - ageDays * day;
      raw.prepare('INSERT INTO runs (id, kind, status, params_json, result_json, created_at, updated_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'teardown', status, '{}', '{"ok":1}', t, t, t);
      raw.prepare('INSERT INTO run_events (run_id, seq, type, data_json, created_at) VALUES (?, 0, ?, ?, ?)').run(id, 'stage', '{}', t);
    };
    addRun('fresh', 1);
    addRun('week', 8);
    addRun('fortnight', 15);
    addRun('month', 31);
    const iso = (ageMs: number) => new Date(now - ageMs).toISOString();
    const addCache = (key: string, ageMs: number) => raw.prepare('INSERT INTO analyses (cache_key, created_at, result_json) VALUES (?, ?, ?)').run(key, iso(ageMs), '{}');
    addCache('obs3:meta:x:US:kw', 25 * 3_600_000); // > 24h TTL
    addCache('obs3:meta:y:US:kw', 2 * 3_600_000);
    addCache('profsearch1:meta:nike:ALL', 30 * 3_600_000);
    addCache('discover:nike', 30 * 3_600_000);
    addCache('web2:nike', 3 * day); // 7-day TTL: kept
    addCache('plan:nike', 8 * day);
    addCache('summary:nike.com:m:v1', 30 * 3_600_000);
    addCache('ad:abc', 400 * day); // content-keyed: never pruned
    raw.prepare('INSERT INTO usage_counters (day, scope, units, ops) VALUES (?, ?, 1, 1)').run('2026-09-01', 'global');
    raw.prepare('INSERT INTO usage_counters (day, scope, units, ops) VALUES (?, ?, 1, 1)').run('2026-12-19', 'global');

    const report = await pruneOldData(envWith(db, { CACHE_TTL_HOURS: '24' }), now);

    const events = raw.prepare('SELECT run_id FROM run_events ORDER BY run_id').all().map((r) => r.run_id);
    expect(events).toEqual(['fresh']);
    const runs = raw.prepare('SELECT id, status, result_json, error FROM runs ORDER BY id').all();
    expect(runs.map((r) => r.id)).toEqual(['fortnight', 'fresh', 'week']);
    const fortnight = runs.find((r) => r.id === 'fortnight')!;
    expect(fortnight.result_json).toBeNull();
    expect(fortnight.status).toBe('error');
    expect(fortnight.error).toBe(EXPIRED_RUN_MESSAGE);
    expect(runs.find((r) => r.id === 'week')!.result_json).toBe('{"ok":1}');
    const keys = raw.prepare('SELECT cache_key FROM analyses ORDER BY cache_key').all().map((r) => r.cache_key);
    expect(keys).toEqual(['ad:abc', 'obs3:meta:y:US:kw', 'web2:nike']);
    expect(raw.prepare('SELECT day FROM usage_counters').all().map((r) => r.day)).toEqual(['2026-12-19']);
    expect(report).toMatchObject({ run_events: 3, run_results: 2, runs: 1, analyses: 5, usage: 1 });
  });
});
