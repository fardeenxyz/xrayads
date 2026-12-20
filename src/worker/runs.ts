/**
 * Durable runs.
 *
 * A teardown / compare / discover started from the dashboard becomes a `runs` row and a Cloudflare Workflow
 * instance (`RunWorkflow`). The workflow executes the engine in a step that belongs to the Workflow, not to the
 * browser request — so closing the tab doesn't stop it. Progress is an append-only `run_events` log (seq = SSE id),
 * so a client can join late, drop and reconnect with Last-Event-ID, or reopen the run by URL later.
 *
 * Commit point: the engine's `done` event is NOT stored; the run row flips to `done` with its result in one UPDATE,
 * and the events stream emits the terminal `done` (or `error`) event from that row. Nothing can be half-finished.
 */
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { CompareResult, DiscoverResult, EngineEvent, RunKind, RunRecord, RunState, TeardownResult } from '../shared/types';
import type { CompareInput, DiscoverInput, TeardownInput } from '../shared/schemas';
import { GAPS_PROMPT_VERSION } from '../shared/schemas';
import type { Env } from './env';
import { createEngine, resolveBrandInput } from './core/engine';
import { getBrandProfiles, putBrandProfiles, upsertBrand } from './core/d1';
import { isDemo, readConfig } from './env';
import { parseCaller, UNKNOWN_CALLER, type Caller } from './limits';
import { slugifyBrand } from '../shared/format';

export interface RunWorkflowParams {
  runId: string;
}

interface RunRow {
  id: string;
  kind: RunKind;
  status: RunState;
  dedupe_key: string | null;
  params_json: string;
  result_json: string | null;
  error: string | null;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
}

export interface RunEventRow {
  run_id: string;
  seq: number;
  type: string;
  data_json: string;
  created_at: number;
}

interface StoredRunParams {
  input: Record<string, unknown>;
  demo?: boolean;
  /** Who started the run (hashed IP / owner / system): the Workflow has no request, so limits read it from here. */
  caller?: Caller;
}

const now = (): number => Date.now();
/** An identical run still queued/running within this window is reused instead of starting a second one. */
const DEDUPE_WINDOW_MS = 30 * 60_000;
/** A finished identical run this recent is reopened as-is (0 credits, 0 AI calls) unless the caller asks to refresh. */
const MAX_REUSE_HOURS = 24;

/* ------------------------------------------------------------------ */
/* D1 helpers                                                          */
/* ------------------------------------------------------------------ */

export async function getRunRow(db: D1Database, id: string): Promise<RunRow | null> {
  return db.prepare('SELECT * FROM runs WHERE id = ?').bind(id).first<RunRow>();
}

/** A queued run whose Workflow hasn't started within this time is checked (and failed if the instance is gone). */
const START_GRACE_MS = 45_000;
/** A running run with no progress for this long is checked the same way. */
const STALL_MS = 10 * 60_000;
/** Hard ceiling: teardowns take ~1 min and compares a few; anything still unfinished after this is stopped. */
const MAX_RUN_AGE_MS = 30 * 60_000;
const STALE_MESSAGE = 'This run stopped before it finished — start it again.';

/**
 * Watchdog for runs whose Workflow never started or died without writing a result (seen in production: the
 * instance didn't exist, so the run sat "queued" forever and every open tab kept polling it). A run past its
 * grace period is checked against its Workflow instance; a missing, errored, terminated or already-complete
 * instance means nothing will ever finish the row, so it is failed — streams end and a new run can start.
 */
export async function reconcileRun(env: Env, row: RunRow): Promise<RunRow> {
  if (row.status !== 'queued' && row.status !== 'running') return row;
  if (now() - row.created_at > MAX_RUN_AGE_MS) {
    // Past the ceiling, whatever the Workflow says: stop it and free every tab that's waiting on it.
    try {
      await (await env.RUNS.get(row.id)).terminate();
    } catch {
      /* already gone */
    }
    console.warn('[xrayads] failing run past its age limit', row.id);
    await failRun(env.DB, row.id, STALE_MESSAGE);
    return (await getRunRow(env.DB, row.id)) ?? row;
  }
  const idle = now() - (row.status === 'queued' ? row.created_at : row.updated_at);
  if (idle < (row.status === 'queued' ? START_GRACE_MS : STALL_MS)) return row;
  let state: string;
  try {
    const instance = await env.RUNS.get(row.id);
    state = (await instance.status()).status;
  } catch (err) {
    // Only a confirmed "no such instance" counts as dead; any other error (a Workflows hiccup) is inconclusive.
    const message = err instanceof Error ? err.message : String(err);
    if (!/not.?found/i.test(message)) {
      console.warn('[xrayads] run status check inconclusive', row.id, message.slice(0, 200));
      return row;
    }
    state = 'missing';
  }
  // Still alive in Workflows (queued behind others, running, paused or waiting), or unknown: leave it.
  if (state !== 'missing' && state !== 'errored' && state !== 'terminated' && state !== 'complete') return row;
  console.warn('[xrayads] failing stale run', row.id, row.status, state);
  await failRun(env.DB, row.id, STALE_MESSAGE);
  return (await getRunRow(env.DB, row.id)) ?? row;
}

/** Progress marker: an event written by the run counts as activity for the stall check. */
async function touchRun(db: D1Database, runId: string): Promise<void> {
  await db.prepare("UPDATE runs SET updated_at = ? WHERE id = ? AND status = 'running'").bind(now(), runId).run();
}

export function toRunRecord(row: RunRow, reused = false): RunRecord {
  let input: Record<string, unknown> = {};
  let demo = false;
  try {
    const p = JSON.parse(row.params_json) as StoredRunParams;
    input = p.input ?? {};
    demo = p.demo === true;
  } catch {
    /* leave defaults */
  }
  let result: RunRecord['result'] = null;
  if (row.result_json) {
    try {
      result = JSON.parse(row.result_json) as RunRecord['result'];
    } catch {
      /* leave null */
    }
  }
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    input,
    demo,
    result,
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
    events_url: `/api/runs/${row.id}/events`,
    ...(reused ? { reused: true } : {}),
  };
}

export async function listRunEventsAfter(db: D1Database, runId: string, afterSeq: number): Promise<RunEventRow[]> {
  const { results } = await db
    .prepare('SELECT * FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq ASC')
    .bind(runId, afterSeq)
    .all<RunEventRow>();
  return results ?? [];
}

async function nextRunSeq(db: D1Database, runId: string): Promise<number> {
  const row = await db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 AS next FROM run_events WHERE run_id = ?').bind(runId).first<{ next: number }>();
  return row?.next ?? 0;
}

async function appendRunEvent(db: D1Database, runId: string, seq: number, type: string, data: unknown): Promise<void> {
  await db
    .prepare('INSERT INTO run_events (run_id, seq, type, data_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(runId, seq, type, JSON.stringify(data), now())
    .run();
}

async function markRunRunning(db: D1Database, runId: string): Promise<void> {
  await db.prepare("UPDATE runs SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued'").bind(now(), runId).run();
}

async function finishRun(db: D1Database, runId: string, result: unknown): Promise<void> {
  const ts = now();
  await db
    .prepare("UPDATE runs SET status = 'done', result_json = ?, error = NULL, updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('queued', 'running')")
    .bind(JSON.stringify(result), ts, ts, runId)
    .run();
}

async function failRun(db: D1Database, runId: string, message: string): Promise<void> {
  const ts = now();
  await db
    .prepare("UPDATE runs SET status = 'error', error = ?, updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('queued', 'running')")
    .bind(message, ts, ts, runId)
    .run();
}

/* ------------------------------------------------------------------ */
/* Create / cancel                                                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Run identity                                                        */
/* ------------------------------------------------------------------ */

const TARGET_KEYS = ['brand_or_domain', 'my_domain', 'domain_or_niche'] as const;
const ALL_PLATFORMS = 4;

function normalizeTarget(value: string): string {
  return value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
}

/** Sorted keys, undefined dropped, strings trimmed — so key order and stray whitespace never split identical runs. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * What makes two runs "the same request": the kind, demo or live, and the normalized input — minus `fresh` and
 * `reanalyze`, which say how to run it, not what it is. "HubSpot.com", "https://www.hubspot.com/" and
 * "hubspot.com" are one brand; all four platforms listed equals platforms omitted; country ALL equals none.
 * A teardown that doesn't pass profiles uses the brand's saved picks, so those are part of its identity too:
 * changing the picks makes the next audit a new run instead of reopening one made with the old picks.
 */
async function runKey(db: D1Database, kind: RunKind, input: Record<string, unknown>, demo: boolean | undefined): Promise<string> {
  const { fresh: _fresh, reanalyze: _reanalyze, ...rest } = input;
  const norm: Record<string, unknown> = { ...rest };
  for (const key of TARGET_KEYS) if (typeof norm[key] === 'string') norm[key] = normalizeTarget(norm[key] as string);
  if (Array.isArray(norm.platforms)) {
    const list = [...new Set(norm.platforms as string[])].sort();
    norm.platforms = list.length >= ALL_PLATFORMS ? undefined : list;
  }
  if (typeof norm.country === 'string') {
    const country = norm.country.trim().toUpperCase();
    norm.country = !country || country === 'ALL' ? undefined : country;
  }
  if (Array.isArray(norm.competitors)) norm.competitors = (norm.competitors as string[]).map(normalizeTarget);
  // A compare's gap wording and prompt are part of what it returns: a new prompt version is a new run.
  if (kind === 'compare') norm._gaps = GAPS_PROMPT_VERSION;
  if (kind === 'teardown') {
    // The profiles the run will actually use: explicit picks, else the brand's saved picks. {} / null / none all
    // mean "look up by name", so they key the same.
    let effective = input.profiles as Record<string, unknown> | undefined | null;
    if (effective === undefined && !demo && typeof input.brand_or_domain === 'string') {
      try {
        effective = await getBrandProfiles(db, slugifyBrand(input.brand_or_domain));
      } catch {
        effective = undefined; // no saved picks known: the key just omits them
      }
    }
    norm.profiles = effective && Object.keys(effective).length ? effective : undefined;
  }
  return `v2:${kind}:${demo ? 1 : 0}:${JSON.stringify(canonical(norm))}`;
}

function wantsRefresh(input: Record<string, unknown>): boolean {
  return input.fresh === true || input.reanalyze === true;
}

function sameRefresh(row: RunRow, input: Record<string, unknown>): boolean {
  try {
    const stored = (JSON.parse(row.params_json) as StoredRunParams).input ?? {};
    return (stored.fresh === true) === (input.fresh === true) && (stored.reanalyze === true) === (input.reanalyze === true);
  } catch {
    return false;
  }
}

/** Signs a finished run was degraded by something transient — worth redoing, not reopening for a day. */
const DEGRADED_NOTICE = /failed|could not be|limit is reached|limit reached|unavailable|paused/i;
/** A platform that errored or was skipped for budget, anywhere in the result (incl. each competitor of a compare). */
const DEGRADED_PLATFORM = /"status":"(?:error|skipped)"/;

/** Every `notices` array in the result, at any depth (a compare nests one per competitor teardown). */
function allNotices(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 4 || !value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const v of value) allNotices(v, out, depth + 1);
    return out;
  }
  for (const [key, v] of Object.entries(value)) {
    if (key === 'notices' && Array.isArray(v)) out.push(...v.filter((n): n is string => typeof n === 'string'));
    else if (key !== 'ads' && v && typeof v === 'object') allNotices(v, out, depth + 1);
  }
  return out;
}

/**
 * A result worth reopening: finished, stored, not a stand-in (a live run that fell back to sample data), and not
 * degraded (a platform errored or was skipped for budget, the playbook failed, the daily limit paused breakdowns).
 */
function reusable(row: RunRow, demo: boolean): boolean {
  if (row.status !== 'done' || !row.result_json) return false;
  try {
    const result = JSON.parse(row.result_json) as { mode?: string };
    if (!demo && result.mode === 'demo') return false;
    if (DEGRADED_PLATFORM.test(row.result_json)) return false;
    return !allNotices(result).some((n) => DEGRADED_NOTICE.test(n));
  } catch {
    return false;
  }
}

/** Demo or live as the engine will decide it (an unset flag follows DEMO_MODE). */
function effectiveDemo(env: Env, demo: boolean | undefined): boolean {
  try {
    return isDemo(readConfig(env), demo);
  } catch {
    return demo === true; // misconfigured live mode: the run itself will report the error
  }
}

/**
 * The finished run an identical, non-refresh request would reopen — or null. Exposed so a caller can tell, before
 * charging any quota, that a request will cost nothing.
 */
export async function findReusableRun(env: Env, kind: RunKind, input: Record<string, unknown>, demo: boolean | undefined): Promise<RunRecord | null> {
  if (wantsRefresh(input)) return null;
  const hours = Math.min(MAX_REUSE_HOURS, readConfig(env).cacheTtlHours);
  const key = await runKey(env.DB, kind, input, demo);
  const { results } = await env.DB
    .prepare("SELECT * FROM runs WHERE dedupe_key = ? AND status = 'done' AND finished_at > ? ORDER BY finished_at DESC LIMIT 5")
    .bind(key, now() - hours * 3_600_000)
    .all<RunRow>();
  const eff = effectiveDemo(env, demo);
  const row = (results ?? []).find((r) => reusable(r, eff));
  return row ? toRunRecord(row, true) : null;
}

/* ------------------------------------------------------------------ */
/* Create / cancel                                                     */
/* ------------------------------------------------------------------ */

/**
 * Start a run. In order: reopen a recent finished identical run (no Workflow, no events, 0 credits) unless the
 * request asks to refresh; join an identical in-flight run; otherwise insert the row and spawn the Workflow.
 */
export async function createRun(
  env: Env,
  kind: RunKind,
  input: Record<string, unknown>,
  demo: boolean | undefined,
  caller: Caller = UNKNOWN_CALLER,
): Promise<{ run: RunRecord; existing: boolean }> {
  const db = env.DB;
  const reopened = await findReusableRun(env, kind, input, demo);
  if (reopened) {
    // Explicit picks are a choice to remember even when the audit itself is reopened (a new run would save them).
    if (kind === 'teardown' && input.profiles !== undefined && !effectiveDemo(env, demo) && typeof input.brand_or_domain === 'string') {
      try {
        const picks = input.profiles as Record<string, unknown> | null;
        await upsertBrand(db, resolveBrandInput(input.brand_or_domain));
        await putBrandProfiles(db, slugifyBrand(input.brand_or_domain), picks && Object.keys(picks).length ? (picks as never) : null);
      } catch (err) {
        console.error('[xrayads] could not save picked profiles on reopen', err);
      }
    }
    return { run: reopened, existing: true };
  }

  const dedupeKey = await runKey(db, kind, input, demo);
  const { results: activeRows } = await db
    .prepare("SELECT * FROM runs WHERE dedupe_key = ? AND status IN ('queued', 'running') AND created_at > ? ORDER BY created_at DESC LIMIT 10")
    .bind(dedupeKey, now() - DEDUPE_WINDOW_MS)
    .all<RunRow>();
  // Join an identical in-flight run (same refresh flags) — unless it's a dead one (then it's failed here and a new run starts).
  for (const active of activeRows ?? []) {
    if (!sameRefresh(active, input)) continue;
    const checked = await reconcileRun(env, active);
    if (checked.status === 'queued' || checked.status === 'running') return { run: toRunRecord(checked), existing: true };
  }

  const id = crypto.randomUUID();
  const ts = now();
  const params: StoredRunParams = { input, demo, caller };
  await db
    .prepare('INSERT INTO runs (id, kind, status, dedupe_key, params_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, kind, 'queued', dedupeKey, JSON.stringify(params), ts, ts)
    .run();

  try {
    if (!env.RUNS) throw new Error('The Workflows binding (RUNS) is not configured.');
    await env.RUNS.create({ id, params: { runId: id } satisfies RunWorkflowParams });
  } catch (err) {
    console.error('[xrayads] could not start run workflow', err);
    await failRun(db, id, 'The run could not be started. Try again.');
    throw err;
  }
  const row = (await getRunRow(db, id)) ?? {
    id, kind, status: 'queued' as RunState, dedupe_key: dedupeKey, params_json: JSON.stringify(params), result_json: null, error: null, created_at: ts, updated_at: ts, finished_at: null,
  };
  return { run: toRunRecord(row), existing: false };
}

/** Terminate an in-flight run. Its status becomes `cancelled`; a late finish cannot overwrite it. */
export async function cancelRun(env: Env, id: string): Promise<RunRecord | null> {
  const row = await getRunRow(env.DB, id);
  if (!row) return null;
  if (row.status === 'queued' || row.status === 'running') {
    try {
      const instance = await env.RUNS.get(id);
      await instance.terminate();
    } catch (err) {
      console.error('[xrayads] could not terminate run workflow', id, err);
    }
    const ts = now();
    await env.DB.prepare("UPDATE runs SET status = 'cancelled', error = 'Run cancelled.', updated_at = ?, finished_at = ? WHERE id = ? AND status IN ('queued', 'running')")
      .bind(ts, ts, id)
      .run();
  }
  const after = await getRunRow(env.DB, id);
  return after ? toRunRecord(after) : null;
}

/* ------------------------------------------------------------------ */
/* Execution (runs inside the Workflow step)                           */
/* ------------------------------------------------------------------ */

/**
 * Events are stored almost as emitted. The two large payloads are trimmed:
 * - `done` is never stored (the run row carries the result; the stream synthesizes the terminal event).
 * - `competitor_done` keeps only the summary the dashboard uses (the full teardown lives in the compare result).
 * Discovery progress (`discover_plan` / `discover_candidates` / `discover_checked`) is already compact: names,
 * domains and counts, no ad samples.
 */
function compactForLog(event: EngineEvent): EngineEvent | null {
  if (event.type === 'done') return null;
  if (event.type === 'competitor_done') {
    const t = event.teardown;
    return { type: 'competitor_done', domain: event.domain, teardown: { total_ads: t.total_ads, timings: t.timings } as TeardownResult };
  }
  return event;
}

/** Run the engine for a run row, logging its events, and persist the result (or the error). Never throws. */
export async function executeRun(env: Env, runId: string): Promise<void> {
  const db = env.DB;
  const row = await getRunRow(db, runId);
  if (!row || (row.status !== 'queued' && row.status !== 'running')) return;

  let params: StoredRunParams;
  try {
    params = JSON.parse(row.params_json) as StoredRunParams;
  } catch {
    await failRun(db, runId, 'The run parameters could not be read.');
    return;
  }

  await markRunRunning(db, runId);
  // The run's paid calls count against whoever started it (a run from before limits existed shares one bucket).
  const engine = createEngine(env, parseCaller(params.caller));
  let seq = await nextRunSeq(db, runId);
  let lastTouch = Date.now();
  // Writes are serialized: events emitted concurrently (parallel ad checks, parallel teardowns) must land in seq
  // order, or a stream that already read seq N+1 would never see a late-landing seq N.
  let queue: Promise<void> = Promise.resolve();
  const emit = (event: EngineEvent): Promise<void> => {
    const next = queue.then(() => writeEvent(event));
    queue = next.catch(() => {}); // one bad event never blocks the ones after it
    return next;
  };
  const writeEvent = async (event: EngineEvent): Promise<void> => {
    try {
      const compact = compactForLog(event);
      if (!compact) return;
      await appendRunEvent(db, runId, seq++, compact.type, compact);
      // Keep the stall clock fresh, at most every 30s (one small write, not one per event).
      if (Date.now() - lastTouch > 30_000) {
        lastTouch = Date.now();
        await touchRun(db, runId);
      }
    } catch (err) {
      // Progress logging is best-effort; the result still lands in the runs row.
      console.error('[xrayads] run event write failed', runId, err);
    }
  };

  try {
    let result: unknown;
    if (row.kind === 'teardown') {
      result = await engine.teardownBrandStream(params.input as unknown as TeardownInput, emit, { demo: params.demo });
    } else if (row.kind === 'compare') {
      result = await engine.compareCompetitorsStream(params.input as unknown as CompareInput, emit, { demo: params.demo });
    } else {
      result = await engine.discoverCompetitorsStream(params.input as unknown as DiscoverInput, emit, { demo: params.demo });
    }
    await queue; // every progress event lands before the terminal state does
    await finishRun(db, runId, result);
  } catch (err) {
    console.error('[xrayads] run failed', runId, err);
    try {
      await failRun(db, runId, err instanceof Error ? err.message : String(err));
    } catch (e2) {
      console.error('[xrayads] could not record run failure', runId, e2);
    }
  }
}

/**
 * Cloudflare Workflow behind every run. The step belongs to the Workflow, so it keeps going if the browser
 * disconnects; a retry re-enters executeRun, which reuses everything the engine already saved in D1.
 */
export class RunWorkflow extends WorkflowEntrypoint<Env, RunWorkflowParams> {
  async run(event: WorkflowEvent<RunWorkflowParams>, step: WorkflowStep): Promise<void> {
    const { runId } = event.payload;
    await step.do('start', async () => {
      await markRunRunning(this.env.DB, runId);
      return { started: true };
    });
    await step.do(
      'execute',
      { retries: { limit: 1, delay: '3 seconds', backoff: 'constant' }, timeout: '15 minutes' },
      async () => {
        await executeRun(this.env, runId);
        return { finished: true };
      },
    );
  }
}

/** The terminal `done` event, built from the stored result (the events stream sends this, not a stored row). */
export function doneEvent(result: unknown): EngineEvent {
  return { type: 'done', result: result as TeardownResult | CompareResult | DiscoverResult };
}
