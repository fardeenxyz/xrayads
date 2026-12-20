import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { api } from './api';
import { handleMcpRequest } from './mcp';
import { ConfigError, type Env } from './env';
import { callerFromRequest, limitBody, limitHeaders, QuotaError } from './limits';
import { pruneOldData } from './maintenance';
import { refreshTrackedBrands } from './refresh';
import { RunWorkflow } from './runs';

// Cloudflare Workflows entrypoint for durable runs (wrangler.jsonc → workflows[].class_name).
export { RunWorkflow };

const app = new Hono<{ Bindings: Env }>();

const corsOptions = {
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Accept', 'Last-Event-ID', 'X-XrayAds-Key'],
  exposeHeaders: ['Mcp-Session-Id', 'Content-Type', 'Retry-After'],
  maxAge: 86400,
};

app.use('/api/*', cors(corsOptions));
app.use('/mcp', cors(corsOptions));
app.use('/mcp/*', cors(corsOptions));

// REST API + SSE streaming
app.route('/api', api);

// Remote MCP server over Streamable HTTP
app.all('/mcp', async (c) => handleMcpRequest(c.req.raw, c.env, await callerFromRequest(c.req.raw, c.env)));
app.all('/mcp/*', async (c) => handleMcpRequest(c.req.raw, c.env, await callerFromRequest(c.req.raw, c.env)));

app.notFound((c) => {
  if (c.req.path.startsWith('/api') || c.req.path.startsWith('/mcp')) {
    return c.json({ error: 'Not found', path: c.req.path }, 404);
  }
  return c.text('Not found', 404);
});

app.onError((err, c) => {
  // A daily or burst limit (src/worker/limits.ts) that a route didn't handle itself: 429 with the plain-words reason.
  if (err instanceof QuotaError) return c.json(limitBody(err), err.status, limitHeaders(err));
  // A misconfigured live deployment (e.g. unknown AI_PROVIDER) says exactly what to fix; it holds no secrets.
  if (err instanceof ConfigError) {
    console.error('[xrayads] configuration error:', err.message);
    return c.json({ error: `Server configuration error: ${err.message}` }, 503);
  }
  // Anything else unexpected: log the detail, never echo internals (SQL, upstream bodies, stack) to clients.
  console.error('[xrayads] unhandled error', err);
  return c.json({ error: 'Internal error' }, 500);
});

export default {
  fetch: app.fetch,

  /**
   * Daily Cron Trigger (wrangler.jsonc → triggers.crons). Two independent jobs, in this order:
   * 1. Retention: prune old run logs, old results and expired cache rows (free, D1 only).
   * 2. Tracked-brand refresh (paid ad-list fetches): only when TRACKED_REFRESH_ENABLED=1, and at most
   *    TRACKED_REFRESH_MAX_BRANDS brands per run, so turning the cron on can never surprise-spend.
   * A failure in one never skips the other.
   */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        try {
          console.log('[xrayads] prune', JSON.stringify(await pruneOldData(env)));
        } catch (err) {
          console.error('[xrayads] prune failed', err);
        }
        const enabled = ['1', 'true', 'yes', 'on'].includes((env.TRACKED_REFRESH_ENABLED ?? '').trim().toLowerCase());
        const maxBrands = Math.max(0, Math.floor(Number(env.TRACKED_REFRESH_MAX_BRANDS ?? '3')) || 0);
        if (!enabled || maxBrands === 0) {
          console.log('[xrayads] tracked refresh off (TRACKED_REFRESH_ENABLED / TRACKED_REFRESH_MAX_BRANDS)');
          return;
        }
        try {
          await refreshTrackedBrands(env, { maxBrands });
        } catch (err) {
          console.error('[xrayads] tracked refresh failed', err);
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
