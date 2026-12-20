/**
 * Daily retention (Cron Trigger → index.ts `scheduled`). Keeps D1 small on a public deployment:
 *
 * - run_events (the per-run progress log) of runs older than 7 days. A finished run reopens from its stored result,
 *   so old progress logs are never needed again.
 * - runs.result_json older than 14 days (the row stays, marked as expired, so an old link explains itself).
 * - runs older than 30 days.
 * - expired rows of the `analyses` cache whose keys have a fixed TTL (see engine.ts / discovery.ts). Content-keyed
 *   entries (ad breakdowns, playbooks, gaps) are kept: they are reused whenever the same ads come back.
 * - usage_counters rows older than 60 days.
 *
 * Brands, ads, snapshots and fetch scopes are the index itself and are never pruned here.
 */
import type { Env } from './env';
import { readConfig } from './env';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const RETENTION = {
  runEventsDays: 7,
  runResultDays: 14,
  runDays: 30,
  usageDays: 60,
} as const;

/** Shown when someone reopens a run whose result was pruned. */
export const EXPIRED_RUN_MESSAGE = `This result was cleared after ${RETENTION.runResultDays} days. Run it again to get a fresh one.`;

/** Rows deleted per statement, and the most statements per table per run (keeps each cron well inside D1 limits). */
const CHUNK = 2000;
const MAX_CHUNKS = 25;

export interface PruneReport {
  run_events: number;
  run_results: number;
  runs: number;
  analyses: number;
  usage: number;
  ms: number;
}

/**
 * Key-prefix families of the analyses cache and how long their entries stay usable. `[from, to)` is a key range so
 * the UNIQUE index on cache_key serves the delete. TTLs mirror the readers:
 *   obs*: (discovery observations) CACHE_TTL_HOURS · profsearch1:, profiles:, discover:, summary: CACHE_TTL_HOURS
 *   web*: (web finds) 7 days · plan: (search plans) 7 days
 */
function cacheFamilies(cacheTtlMs: number): { name: string; from: string; to: string; ttlMs: number }[] {
  return [
    { name: 'obs', from: 'obs', to: 'obt', ttlMs: cacheTtlMs },
    { name: 'profsearch', from: 'profsearch', to: 'profsearci', ttlMs: cacheTtlMs },
    { name: 'profiles', from: 'profiles:', to: 'profiles;', ttlMs: cacheTtlMs },
    { name: 'discover', from: 'discover:', to: 'discover;', ttlMs: cacheTtlMs },
    { name: 'summary', from: 'summary:', to: 'summary;', ttlMs: cacheTtlMs },
    { name: 'web', from: 'web', to: 'wec', ttlMs: 7 * DAY_MS },
    { name: 'plan', from: 'plan:', to: 'plan;', ttlMs: 7 * DAY_MS },
  ];
}

/** Run a chunked DELETE (`sql` must delete at most CHUNK rows) until nothing is left or the chunk budget runs out. */
async function deleteInChunks(db: D1Database, sql: string, binds: unknown[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const res = await db.prepare(sql).bind(...binds).run();
    const changed = res.meta?.changes ?? 0;
    total += changed;
    if (changed < CHUNK) break;
  }
  return total;
}

/** Prune old data. Each step is isolated: one failing table never stops the others. */
export async function pruneOldData(env: Env, nowMs = Date.now()): Promise<PruneReport> {
  const db = env.DB;
  const started = Date.now();
  const report: PruneReport = { run_events: 0, run_results: 0, runs: 0, analyses: 0, usage: 0, ms: 0 };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      console.error(`[xrayads] prune step "${name}" failed`, err);
    }
  };

  // 1. Progress logs of runs older than 7 days (runs live ≤ 30 minutes, so the run's age is its events' age).
  await step('run_events', async () => {
    report.run_events = await deleteInChunks(
      db,
      `DELETE FROM run_events WHERE rowid IN (
         SELECT e.rowid FROM runs r JOIN run_events e ON e.run_id = r.id WHERE r.created_at < ?1 LIMIT ${CHUNK})`,
      [nowMs - RETENTION.runEventsDays * DAY_MS],
    );
  });

  // 2. Results older than 14 days: drop the payload, keep the row. A finished run becomes an error that says why,
  //    so reopening its link shows a clear message instead of an empty page.
  await step('run_results', async () => {
    const res = await db
      .prepare(
        `UPDATE runs SET result_json = NULL,
           status = CASE WHEN status = 'done' THEN 'error' ELSE status END,
           error = CASE WHEN status = 'done' THEN ?2 ELSE error END
         WHERE created_at < ?1 AND result_json IS NOT NULL`,
      )
      .bind(nowMs - RETENTION.runResultDays * DAY_MS, EXPIRED_RUN_MESSAGE)
      .run();
    report.run_results = res.meta?.changes ?? 0;
  });

  // 3. Runs older than 30 days — only once their events are gone (step 1 may stop at its chunk budget on a huge
  //    backlog; deleting the parent first would orphan events that the run-joined delete can never reach again).
  await step('runs', async () => {
    report.runs = await deleteInChunks(
      db,
      `DELETE FROM runs WHERE rowid IN (
         SELECT r.rowid FROM runs r WHERE r.created_at < ?1 AND NOT EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = r.id) LIMIT ${CHUNK})`,
      [nowMs - RETENTION.runDays * DAY_MS],
    );
  });

  // 4. Expired cache entries with a fixed TTL. created_at is an ISO-8601 string, so string comparison is time order.
  const cacheTtlMs = readConfig(env).cacheTtlHours * HOUR_MS;
  for (const fam of cacheFamilies(cacheTtlMs)) {
    await step(`analyses:${fam.name}`, async () => {
      report.analyses += await deleteInChunks(
        db,
        `DELETE FROM analyses WHERE id IN (
           SELECT id FROM analyses WHERE cache_key >= ?1 AND cache_key < ?2 AND created_at < ?3 LIMIT ${CHUNK})`,
        [fam.from, fam.to, new Date(nowMs - fam.ttlMs).toISOString()],
      );
    });
  }

  // 5. Old usage counters (days are YYYY-MM-DD, so string comparison works).
  await step('usage', async () => {
    const res = await db
      .prepare('DELETE FROM usage_counters WHERE day < ?1')
      .bind(new Date(nowMs - RETENTION.usageDays * DAY_MS).toISOString().slice(0, 10))
      .run();
    report.usage = res.meta?.changes ?? 0;
  });

  report.ms = Date.now() - started;
  return report;
}
