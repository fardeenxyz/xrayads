import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import {
  compareInputSchema,
  diffInputSchema,
  discoverInputSchema,
  fetchAdsInputSchema,
  teardownInputSchema,
  profileSearchInputSchema,
  searchAdsInputSchema,
  trackBrandInputSchema,
  whatsNewInputSchema,
} from '../shared/schemas';
import { PROMPT_DEFS, TOOL_DEFS, type ToolName } from '../shared/tools';
import { isDemo, type Env } from './env';
import { createEngine, type Engine } from './core/engine';
import { checkBurst, QuotaError, toolBucket, UNKNOWN_CALLER, type Caller } from './limits';
import { compactSearchResult, searchAds } from './core/search';
import { compactWhatsNew } from './core/tracking';

const SERVER_INSTRUCTIONS = `XrayAds is a cross-platform competitor ad teardown engine covering the Meta, Google/YouTube, TikTok and LinkedIn ad libraries, with AI analysis of every ad and results saved for 24 hours.

Typical workflows:
- "Tear down ridgelinesupply.com" → teardown_brand
- "Who are my competitors and where are the gaps?" → compare_competitors (auto-discovers competitors from your domain)
- "What did they launch or stop since last time?" → diff_brand_ads
- "Keep an eye on ridgelinesupply.com" → track_brand (re-checked by a scheduled refresh, no AI calls); "What's new this week?" → whats_new (0 credits)
- "Which saved ads mention free shipping?" / "longest-running hooks we've seen" → search_ads (0 credits: searches every ad already saved, across brands)

Data honesty: longevity (days running) shows sustained investment, not proof of return. Never present spend, impressions, ROAS or conversions as facts — the tools never return them. Some platforms legitimately return zero ads for a brand (LinkedIn skews B2B; TikTok Ad Library coverage varies by region); report coverage per platform instead of treating it as an error.`;

async function dispatch(engine: Engine, name: ToolName, args: unknown, env: Env) {
  switch (name) {
    case 'search_ads':
      return compactSearchResult(await searchAds(env, searchAdsInputSchema.parse(args), { defaultLimit: 12 }));
    case 'track_brand':
      return engine.trackBrand(trackBrandInputSchema.parse(args));
    case 'whats_new':
      return compactWhatsNew(await engine.whatsNew(whatsNewInputSchema.parse(args)));
    case 'search_profiles':
      return engine.searchProfiles(profileSearchInputSchema.parse(args));
    case 'discover_competitors':
      return engine.discoverCompetitors(discoverInputSchema.parse(args));
    case 'fetch_brand_ads':
      return engine.fetchBrandAds(fetchAdsInputSchema.parse(args));
    case 'teardown_brand':
      return engine.teardownBrand(teardownInputSchema.parse(args));
    case 'compare_competitors':
      return engine.compareCompetitors(compareInputSchema.parse(args));
    case 'diff_brand_ads':
      return engine.diffBrandAds(diffInputSchema.parse(args));
    default:
      throw new Error(`Unknown tool: ${name satisfies never}`);
  }
}

/** Live mode is on for this deployment (demo calls are free and never limited). Config errors count as live. */
function liveDeployment(engine: Engine): boolean {
  try {
    return !isDemo(engine.cfg);
  } catch {
    return true;
  }
}

/**
 * Build a fresh stateless MCP server bound to this Worker's environment. `caller` (the request's IP / owner key)
 * decides which limits paid tools count against — see src/worker/limits.ts.
 */
export function createMcpServer(env: Env, caller: Caller = UNKNOWN_CALLER): McpServer {
  const server = new McpServer({ name: 'xrayads', version: '0.1.0' }, { instructions: SERVER_INSTRUCTIONS });

  for (const def of TOOL_DEFS) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.schema,
        annotations: def.annotations,
      },
      async (args: unknown) => {
        try {
          // One engine per tool call: the daily claim is made once per engine, so calls batched into one HTTP
          // request must not share it (each paid call is counted on its own).
          const engine = createEngine(env, caller);
          // Paid tools: short-window burst limit per IP first (daily caps are claimed by the engine on a live call).
          const bucket = toolBucket(def.name);
          if (bucket && liveDeployment(engine)) {
            const limited = await checkBurst(env, caller, bucket);
            if (limited) throw limited;
          }
          const result = await dispatch(engine, def.name, args, env);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          };
        } catch (err) {
          // A limit is an expected answer, not a bug: say it plainly, without the "error" prefix.
          if (err instanceof QuotaError) return { isError: true, content: [{ type: 'text' as const, text: err.message }] };
          return {
            isError: true,
            content: [{ type: 'text' as const, text: `XrayAds error (${def.name}): ${err instanceof Error ? err.message : String(err)}` }],
          };
        }
      },
    );
  }

  for (const prompt of PROMPT_DEFS) {
    const argsSchema: Record<string, z.ZodString | z.ZodOptional<z.ZodString>> = {};
    for (const a of prompt.args) {
      argsSchema[a.name] = a.required ? z.string().describe(a.description) : z.string().optional().describe(a.description);
    }
    server.registerPrompt(
      prompt.name,
      { title: prompt.title, description: prompt.description, argsSchema },
      async (args: Record<string, string | undefined>) => ({
        description: prompt.description,
        messages: [
          {
            role: 'user' as const,
            content: { type: 'text' as const, text: prompt.build(args) },
          },
        ],
      }),
    );
  }

  return server;
}

/**
 * Stateless servers offer no standalone GET SSE stream and no sessions to DELETE. The Streamable HTTP spec
 * says to answer 405 then; a 200 stream that closes at once makes SDK clients reconnect in a loop.
 */
function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }), {
    status: 405,
    headers: { Allow: 'POST', 'Content-Type': 'application/json' },
  });
}

/** Handle a Streamable HTTP request to /mcp (stateless: one server + transport per request). */
export async function handleMcpRequest(request: Request, env: Env, caller: Caller = UNKNOWN_CALLER): Promise<Response> {
  if (request.method === 'GET' || request.method === 'DELETE') return methodNotAllowed();
  const server = createMcpServer(env, caller);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // Best-effort cleanup; the response body is already fully buffered in JSON mode.
    void server.close().catch(() => {});
  }
}
