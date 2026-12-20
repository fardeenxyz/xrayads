import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { z } from 'zod';
import type { EngineEvent, Platform } from '../shared/types';
import { PLATFORMS } from '../shared/types';
import {
  brandProfilesSchema,
  briefInputSchema,
  compareInputSchema,
  diffInputSchema,
  discoverInputSchema,
  fetchAdsInputSchema,
  profileSearchInputSchema,
  searchAdsInputSchema,
  teardownInputSchema,
  trackBrandInputSchema,
  whatsNewInputSchema,
} from '../shared/schemas';
import { getToolDef, PROMPT_DEFS, TOOL_DEFS, type ToolName } from '../shared/tools';
import type { Env } from './env';
import { isDemo, readConfig } from './env';
import { configSummary, createEngine, resolveBrandInput, type Engine } from './core/engine';
import { listRecentBrands, TRACKED_BRANDS_LIMIT } from './core/d1';
import { brandChanges, clampDays, compactWhatsNew, DEFAULT_CHANGES_DAYS, demoBrandChanges, demoBrandFor, demoBrandList, setTracking, TrackingError } from './core/tracking';
import { cancelRun, createRun, findReusableRun, getRunRow, listRunEventsAfter, reconcileRun, toRunRecord } from './runs';
import { googlePreview } from './preview';
import { AiError } from './core/ai';
import { compactSearchResult, getIndexStats, searchAds } from './core/search';
import { callerFromRequest, checkBurst, limitBody, limitHeaders, peekLiveOp, QuotaError, toolBucket, type Caller, type LimitBucket } from './limits';

type AppEnv = { Bindings: Env; Variables: { caller: Caller } };
export const api = new Hono<AppEnv>();

// Who is asking (hashed IP, or the owner via x-xrayads-key): paid routes count and limit against it (limits.ts).
api.use('*', async (c, next) => {
  c.set('caller', await callerFromRequest(c.req.raw, c.env));
  await next();
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const truthy = (v: string | undefined | null): boolean => v === '1' || v === 'true' || v === 'yes' || v === 'on';

/** `meta,google,meta` → ['meta', 'google']: unknown names dropped, duplicates removed (the engine dedupes again). */
function parsePlatforms(raw: string | undefined | null): Platform[] | undefined {
  if (!raw) return undefined;
  const list = raw
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is Platform => (PLATFORMS as readonly string[]).includes(p));
  const unique = [...new Set(list)];
  return unique.length ? unique : undefined;
}

async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 429 with the limit explained in plain words, plus what still works for free. */
function limited(c: Context<AppEnv>, err: QuotaError) {
  return c.json(limitBody(err), err.status, limitHeaders(err));
}

/** Will this call spend credits? Demo calls are free and never limited; a broken live config counts as live. */
function liveCall(env: Env, demo?: boolean): boolean {
  try {
    return !isDemo(readConfig(env), demo);
  } catch {
    return true;
  }
}

/** Short-window burst limit for a paid route: a 429 response to return, or null to go ahead. */
async function burstGuard(c: Context<AppEnv>, bucket: LimitBucket | null, demo?: boolean): Promise<Response | null> {
  if (!bucket || !liveCall(c.env, demo)) return null;
  const err = await checkBurst(c.env, c.var.caller, bucket);
  return err ? limited(c, err) : null;
}

function badRequest(c: Context<AppEnv>, err: z.ZodError) {
  return c.json(
    {
      error: 'Invalid input',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    },
    400,
  );
}

async function runTool(engine: Engine, name: ToolName, args: unknown, demo?: boolean, env?: Env) {
  switch (name) {
    case 'search_ads':
      if (!env) throw new Error('search_ads needs the Worker environment.');
      // Not passing demo=false on purpose: without an explicit request the index follows the deployment's mode.
      return compactSearchResult(await searchAds(env, searchAdsInputSchema.parse(args), { demo: demo || undefined, defaultLimit: 12 }));
    case 'track_brand':
      return engine.trackBrand(trackBrandInputSchema.parse(args), { demo });
    case 'whats_new':
      return compactWhatsNew(await engine.whatsNew(whatsNewInputSchema.parse(args), { demo }));
    case 'search_profiles':
      return engine.searchProfiles(profileSearchInputSchema.parse(args), { demo });
    case 'discover_competitors':
      return engine.discoverCompetitors(discoverInputSchema.parse(args), { demo });
    case 'fetch_brand_ads':
      return engine.fetchBrandAds(fetchAdsInputSchema.parse(args), { demo });
    case 'teardown_brand':
      return engine.teardownBrand(teardownInputSchema.parse(args), { demo });
    case 'compare_competitors':
      return engine.compareCompetitors(compareInputSchema.parse(args), { demo });
    case 'diff_brand_ads':
      return engine.diffBrandAds(diffInputSchema.parse(args), { demo });
    default:
      throw new Error(`Unknown tool: ${name satisfies never}`);
  }
}

function streamEngine(c: Context<AppEnv>, run: (emit: (event: EngineEvent) => Promise<void>) => Promise<unknown>) {
  return streamSSE(c, async (stream) => {
    let closed = false;
    stream.onAbort(() => {
      closed = true;
    });
    const emit = async (event: EngineEvent) => {
      if (closed) return;
      try {
        await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      } catch {
        closed = true;
      }
    };
    try {
      await run(emit);
    } catch (err) {
      await emit({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Meta                                                                */
/* ------------------------------------------------------------------ */

api.get('/health', (c) => {
  const cfg = readConfig(c.env);
  return c.json({
    ok: true,
    service: 'xrayads',
    version: '0.1.0',
    demo_default: configSummary(cfg).demo_default,
    model: cfg.model,
    time: new Date().toISOString(),
  });
});

api.get('/config', (c) => c.json(configSummary(readConfig(c.env))));

/** Profile picker: exact Meta pages / Google advertisers / LinkedIn companies / TikTok advertisers for a name. */
api.get('/profiles/search', async (c) => {
  const parsed = profileSearchInputSchema.safeParse({
    query: c.req.query('q') ?? c.req.query('query') ?? '',
    country: c.req.query('country') || undefined,
    platforms: parsePlatforms(c.req.query('platforms')),
    fresh: truthy(c.req.query('fresh')) || undefined,
  });
  if (!parsed.success) return badRequest(c, parsed.error);
  const engine = createEngine(c.env, c.var.caller);
  const rawDemo = c.req.query('demo');
  const demo = rawDemo == null ? undefined : truthy(rawDemo);
  const blocked = await burstGuard(c, 'search', demo);
  if (blocked) return blocked;
  try {
    return c.json(await engine.searchProfiles(parsed.data, { demo }));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    throw err;
  }
});

/** Google's own rendered preview of one ad (see preview.ts) — served same-origin so ad blockers don't hide it. */
api.get('/preview/g/:id', (c) => googlePreview(c.req.raw, c.req.param('id'), c.executionCtx));

api.get('/tools', (c) =>
  c.json({
    tools: TOOL_DEFS.map((t) => ({ name: t.name, title: t.title, description: t.description })),
    prompts: PROMPT_DEFS.map((p) => ({ name: p.name, title: p.title, description: p.description })),
  }),
);

/**
 * Demo or live for a D1-only read (brand list, changes): `?demo=` or the deployment's mode. A broken AI config
 * still reads saved brands — nothing here calls the AI.
 */
function demoForRead(env: Env, rawDemo: string | undefined): boolean {
  try {
    return isDemo(readConfig(env), rawDemo === undefined ? undefined : truthy(rawDemo));
  } catch {
    return false;
  }
}

api.get('/brands', async (c) => {
  // With ?demo= (the Brands page always sends it), Demo Mode lists the fixture brands, never D1. Without it: the index.
  const rawDemo = c.req.query('demo');
  if (rawDemo !== undefined && demoForRead(c.env, rawDemo)) return c.json(demoBrandList());
  try {
    // Tracked brands sort first and are capped well below 24, so the count below is complete.
    const brands = await listRecentBrands(c.env.DB, 24);
    return c.json({ mode: 'live', brands, tracking: { count: brands.filter((b) => b.tracked).length, limit: TRACKED_BRANDS_LIMIT } });
  } catch (err) {
    console.error('[xrayads] brand list failed', err);
    return c.json({ brands: [], notice: 'Saved brands are unavailable right now.' });
  }
});

/** Track (or untrack) a saved brand: the scheduled Cron refresh re-checks its ad lists (no AI calls). Body: { tracked }. */
api.put('/brands/:id/track', async (c) => {
  const body = await readJson(c);
  if (typeof body.tracked !== 'boolean') return c.json({ error: 'Send { "tracked": true } or { "tracked": false }.' }, 400);
  if (body.demo === true || isDemo(readConfig(c.env))) {
    return c.json({ error: 'Demo Mode: tracking is not saved. Turn Demo Mode off to track a real brand.' }, 400);
  }
  try {
    return c.json(await setTracking(c.env.DB, c.req.param('id'), body.tracked, { exact: true }));
  } catch (err) {
    if (err instanceof TrackingError) return c.json({ error: err.message }, err.status);
    console.error('[xrayads] track brand failed', err);
    return c.json({ error: 'Tracking is unavailable right now.' }, 503);
  }
});

/** New and stopped ads for one brand in the last ?days= days (default 7, max 30). Read from D1: 0 credits. */
api.get('/brands/:id/changes', async (c) => {
  const id = c.req.param('id');
  const days = clampDays(c.req.query('days') ?? DEFAULT_CHANGES_DAYS);
  const rawDemo = c.req.query('demo');
  if (demoForRead(c.env, rawDemo)) {
    const def = demoBrandFor(id);
    return def ? c.json(demoBrandChanges(def, days)) : c.json({ error: `"${id.slice(0, 80)}" is not a demo brand.` }, 404);
  }
  try {
    const changes = await brandChanges(c.env.DB, id, days, Date.now(), { exact: true });
    return changes ? c.json(changes) : c.json({ error: `No saved brand "${id.slice(0, 80)}".` }, 404);
  } catch (err) {
    console.error('[xrayads] brand changes failed', err);
    return c.json({ error: 'Changes are unavailable right now.' }, 503);
  }
});

/** Save (or clear, with {}) the exact profiles picked for a brand — remembered for its next teardown. */
api.put('/brands/:id/profiles', async (c) => {
  const id = c.req.param('id');
  const body = await readJson(c);
  const parsed = brandProfilesSchema.safeParse(body.profiles ?? {});
  if (!parsed.success) return badRequest(c, parsed.error);
  const profiles = Object.fromEntries(Object.entries(parsed.data).filter(([, p]) => p)) as Record<string, { id: string; name: string }>;
  try {
    await c.env.DB.prepare(
      `INSERT INTO brands (id, query, domain, display_name, profiles_json) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET profiles_json = excluded.profiles_json`,
    )
      .bind(id, body.query ? String(body.query).slice(0, 120) : id, body.domain ? String(body.domain).slice(0, 120) : null, body.name ? String(body.name).slice(0, 120) : null, Object.keys(profiles).length ? JSON.stringify(profiles) : null)
      .run();
  } catch {
    return c.json({ error: 'Saved profiles are unavailable right now.' }, 503);
  }
  return c.json({ id, profiles });
});

/* ------------------------------------------------------------------ */
/* Convenience REST endpoints (mirror the shared tool registry)        */
/* ------------------------------------------------------------------ */

api.post('/discover', async (c) => {
  const body = await readJson(c);
  const parsed = discoverInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'run', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await runTool(createEngine(c.env, c.var.caller), 'discover_competitors', parsed.data, body.demo === true));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

api.post('/ads', async (c) => {
  const body = await readJson(c);
  const parsed = fetchAdsInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'run', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await runTool(createEngine(c.env, c.var.caller), 'fetch_brand_ads', parsed.data, body.demo === true));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

api.post('/teardown', async (c) => {
  const body = await readJson(c);
  const parsed = teardownInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'run', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await runTool(createEngine(c.env, c.var.caller), 'teardown_brand', parsed.data, body.demo === true));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

api.post('/compare', async (c) => {
  const body = await readJson(c);
  const parsed = compareInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'run', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await runTool(createEngine(c.env, c.var.caller), 'compare_competitors', parsed.data, body.demo === true));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

/** A creative brief written from the user's saved ads (one AI call; Demo Mode computes it without AI). */
api.post('/brief', async (c) => {
  const body = await readJson(c);
  const parsed = briefInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'search', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await createEngine(c.env, c.var.caller).briefSavedAds(parsed.data, { demo: body.demo === true }));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    const status = err instanceof AiError ? (err.status === 402 ? 402 : 502) : 502;
    return c.json({ error: err instanceof Error ? err.message : String(err) }, status);
  }
});

api.post('/diff', async (c) => {
  const body = await readJson(c);
  const parsed = diffInputSchema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, 'run', body.demo === true);
  if (blocked) return blocked;
  try {
    return c.json(await runTool(createEngine(c.env, c.var.caller), 'diff_brand_ads', parsed.data, body.demo === true));
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

/* ------------------------------------------------------------------ */
/* Generic tool dispatcher: POST /api/tools/:name                      */
/* ------------------------------------------------------------------ */

api.post('/tools/:name', async (c) => {
  const name = c.req.param('name');
  const def = getToolDef(name);
  if (!def) return c.json({ error: `Unknown tool "${name}". Available: ${TOOL_DEFS.map((t) => t.name).join(', ')}` }, 404);
  const body = await readJson(c);
  const parsed = def.schema.safeParse(body);
  if (!parsed.success) return badRequest(c, parsed.error);
  const blocked = await burstGuard(c, toolBucket(def.name), body.demo === true);
  if (blocked) return blocked;
  try {
    const result = await runTool(createEngine(c.env, c.var.caller), def.name, parsed.data, body.demo === true, c.env);
    if (c.req.query('format') === 'markdown' && typeof (result as { markdown?: string }).markdown === 'string') {
      return c.text((result as { markdown: string }).markdown, 200, { 'content-type': 'text/markdown; charset=utf-8' });
    }
    return c.json(result);
  } catch (err) {
    if (err instanceof TrackingError) return c.json({ error: err.message }, err.status);
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

/* ------------------------------------------------------------------ */
/* SSE streaming                                                       */
/* ------------------------------------------------------------------ */

api.get('/teardown/stream', async (c) => {
  const q = c.req.query();
  const parsed = teardownInputSchema.safeParse({
    brand_or_domain: q.brand ?? q.brand_or_domain ?? '',
    platforms: parsePlatforms(q.platforms),
    max_ads: q.max_ads ? Number(q.max_ads) : undefined,
    country: q.country || undefined,
    fresh: truthy(q.fresh),
  });
  if (!parsed.success) return badRequest(c, parsed.error);
  const engine = createEngine(c.env, c.var.caller);
  const demo = q.demo === undefined ? undefined : truthy(q.demo);
  const blocked = await burstGuard(c, 'run', demo);
  if (blocked) return blocked;
  return streamEngine(c, (emit) => engine.teardownBrandStream(parsed.data, emit, { demo }));
});

api.get('/compare/stream', async (c) => {
  const q = c.req.query();
  const competitors = q.competitors
    ? q.competitors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const parsed = compareInputSchema.safeParse({
    my_domain: q.my_domain ?? q.domain ?? '',
    competitors,
    platforms: parsePlatforms(q.platforms),
    max_ads: q.max_ads ? Number(q.max_ads) : undefined,
    country: q.country || undefined,
    fresh: truthy(q.fresh),
  });
  if (!parsed.success) return badRequest(c, parsed.error);
  const engine = createEngine(c.env, c.var.caller);
  const demo = q.demo === undefined ? undefined : truthy(q.demo);
  const blocked = await burstGuard(c, 'run', demo);
  if (blocked) return blocked;
  return streamEngine(c, (emit) => engine.compareCompetitorsStream(parsed.data, emit, { demo }));
});

/* ------------------------------------------------------------------ */
/* Durable runs                                                        */
/*                                                                     */
/* POST /api/runs starts a run (Workflow-backed), GET /api/runs/:id    */
/* reads its state/result, GET /api/runs/:id/events is the SSE stream  */
/* (replay + live, resumable via Last-Event-ID or ?after=<seq>).       */
/* ------------------------------------------------------------------ */

const RUN_SCHEMAS = {
  teardown: teardownInputSchema,
  compare: compareInputSchema,
  discover: discoverInputSchema,
} as const;

api.post('/runs', async (c) => {
  const body = await readJson(c);
  const kind = body.kind;
  if (kind !== 'teardown' && kind !== 'compare' && kind !== 'discover') {
    return c.json({ error: 'kind must be one of: teardown, compare, discover' }, 400);
  }
  const parsed = RUN_SCHEMAS[kind].safeParse(body.input ?? {});
  if (!parsed.success) return badRequest(c, parsed.error);
  const demo = body.demo === undefined ? undefined : body.demo === true;
  const input = parsed.data as Record<string, unknown>;
  // Reopening a finished identical run costs nothing: it skips every limit (createRun then reopens it and keeps any
  // explicit profile picks). Otherwise a new live run gets the burst limit, then a read-only look at the daily caps,
  // so a capped caller gets a 429 now instead of a run that fails on its first paid call. The engine's claim inside
  // the run is what actually counts, so anything served from saved results is still never charged.
  if (liveCall(c.env, demo) && !(await findReusableRun(c.env, kind, input, demo).catch(() => null))) {
    const blocked = (await checkBurst(c.env, c.var.caller, 'run')) ?? (await peekLiveOp(c.env, c.var.caller, kind));
    if (blocked) return limited(c, blocked);
  }
  try {
    const { run, existing } = await createRun(c.env, kind, input, demo, c.var.caller);
    return c.json(run, existing ? 200 : 202);
  } catch (err) {
    if (err instanceof QuotaError) return limited(c, err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

api.get('/runs/:id', async (c) => {
  const found = await getRunRow(c.env.DB, c.req.param('id')).catch(() => null);
  const row = found ? await reconcileRun(c.env, found).catch(() => found) : null;
  if (!row) return c.json({ error: 'Run not found' }, 404);
  return c.json(toRunRecord(row));
});

api.post('/runs/:id/cancel', async (c) => {
  const run = await cancelRun(c.env, c.req.param('id')).catch(() => null);
  if (!run) return c.json({ error: 'Run not found' }, 404);
  return c.json(run);
});

/** One events connection lasts at most this long; the client reconnects with its cursor. */
const STREAM_MAX_MS = 5 * 60_000;

api.get('/runs/:id/events', async (c) => {
  const runId = c.req.param('id');
  const initial = await getRunRow(c.env.DB, runId).catch(() => null);
  if (!initial) return c.json({ error: 'Run not found' }, 404);

  // Resume point: the standard SSE Last-Event-ID header, or ?after=<seq> for fetch-based clients.
  const rawAfter = c.req.header('last-event-id') ?? c.req.query('after');
  const afterNum = rawAfter !== undefined && rawAfter !== '' ? Number(rawAfter) : Number.NaN;
  let cursor = Number.isFinite(afterNum) ? afterNum : -1;

  return streamSSE(c, async (stream) => {
    let closed = false;
    stream.onAbort(() => {
      closed = true;
    });
    let lastWrite = Date.now();
    let lastCheck = 0;
    let lastEventAt = Date.now();
    const openedAt = Date.now();
    let sawError = false;
    const write = async (seq: number, type: string, data: unknown) => {
      await stream.writeSSE({ id: String(seq), event: type, data: JSON.stringify(data) });
      lastWrite = Date.now();
    };
    const flush = async (): Promise<void> => {
      const events = await listRunEventsAfter(c.env.DB, runId, cursor).catch(() => []);
      for (const ev of events) {
        if (closed) return;
        let data: unknown;
        try {
          data = JSON.parse(ev.data_json);
        } catch {
          continue;
        }
        if (ev.type === 'error') sawError = true;
        await write(ev.seq, ev.type, data);
        cursor = ev.seq;
        lastEventAt = Date.now();
      }
    };
    try {
      while (!closed) {
        await flush();
        if (closed) break;
        let row = await getRunRow(c.env.DB, runId).catch(() => null);
        if (!row) break;
        // Every ~15s, make sure the run is still alive (a dead Workflow would otherwise keep this loop polling).
        if (Date.now() - lastCheck > 15_000) {
          lastCheck = Date.now();
          row = await reconcileRun(c.env, row).catch(() => row);
          if (!row) break;
        }
        if (row.status === 'done' || row.status === 'error' || row.status === 'cancelled') {
          // The status flip is the commit point; flush anything written just before it, then end the stream.
          await flush();
          if (closed) break;
          if (row.status === 'done') {
            const record = toRunRecord(row);
            await write(cursor + 1, 'done', { type: 'done', result: record.result });
          } else if (!sawError) {
            await write(cursor + 1, 'error', {
              type: 'error',
              message: row.error ?? (row.status === 'cancelled' ? 'Run cancelled.' : 'The run failed.'),
            });
          }
          break;
        }
        // Bounded connection: after 5 minutes the stream closes and the client resumes from its last event id.
        if (Date.now() - openedAt > STREAM_MAX_MS) break;
        if (Date.now() - lastWrite > 10_000) {
          await stream.write(': keepalive\n\n');
          lastWrite = Date.now();
        }
        // Poll every second while events flow; back off to 5s when nothing has happened for 30s.
        await stream.sleep(Date.now() - lastEventAt > 30_000 ? 5000 : 1000);
      }
    } catch (err) {
      if (!closed) console.error('[xrayads] run events stream failed', runId, err);
    }
  });
});

/** Tiny helper for the UI: resolve what a typed query will be treated as. */
api.get('/resolve', (c) => {
  const q = c.req.query('q') ?? '';
  return c.json({ brand: resolveBrandInput(q) });
});

/* ------------------------------------------------------------------ */
/* Index search: every saved ad, across brands (0 credits, D1 only)    */
/* ------------------------------------------------------------------ */

/** GET /api/search?q=&platform=&format=&active=1&sort=&limit=&offset=&demo= */
api.get('/search', async (c) => {
  const q = c.req.query();
  const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
  const parsed = searchAdsInputSchema.safeParse({
    query: q.q ?? q.query ?? '',
    platform: q.platform || undefined,
    format: q.format || undefined,
    active_only: q.active === undefined || q.active === '' ? undefined : truthy(q.active),
    sort: q.sort || undefined,
    limit: num(q.limit),
    offset: num(q.offset),
  });
  if (!parsed.success) return badRequest(c, parsed.error);
  const demo = q.demo === undefined ? undefined : truthy(q.demo);
  try {
    return c.json(await searchAds(c.env, parsed.data, { demo }));
  } catch (err) {
    console.error('[xrayads] index search failed', err);
    return c.json({ error: 'Search is unavailable right now.' }, 503);
  }
});

/** GET /api/index/stats?demo= — ads, brands, AI breakdowns and ads per platform in the index. */
api.get('/index/stats', async (c) => {
  const raw = c.req.query('demo');
  try {
    return c.json(await getIndexStats(c.env, { demo: raw === undefined ? undefined : truthy(raw) }));
  } catch (err) {
    console.error('[xrayads] index stats failed', err);
    return c.json({ error: 'Index stats are unavailable right now.' }, 503);
  }
});
