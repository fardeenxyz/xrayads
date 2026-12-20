# XrayAds

> Built for the [Fireworks Ultra-fast Buildathon](https://ultra-fast-buildathon.fireworks.ai/) · **Indie track** · model
> option **Open + closed**. Started during build week (Dec 14–20, 2026). See [Built with Fireworks Nexus](#built-with-fireworks-nexus).

**Before you spend money on ads, see what your competitors are already running. Type a competitor's name or domain and
XrayAds pulls their active ads from Meta, Google/YouTube, LinkedIn and TikTok, ranks them by how long they've run, and
breaks down each one's hook, offer and angle, plus a playbook of what they keep betting on.**

Open source (MIT). Runs on Cloudflare Workers. Use it from the dashboard, from Claude or Cursor through a remote MCP server, or through a REST + SSE API.

**Live demo: https://xrayads.com** · [Evaluation on real brands](docs/evaluation.md) · [Architecture](docs/architecture.md)

No keys needed to try it: the live demo has fair-use daily limits, searching the index and reopening recent audits are
free, and [demo mode](#quick-start-demo-mode-zero-keys) runs the whole product locally with zero keys.

![Audit of a real brand: playbook strip and ad grid](docs/screenshots/audit.png)

## The problem

Every major ad platform publishes a free ad library. A competitor teardown still means opening four libraries with
four different UIs and finding the right advertiser (searching "Modal" on Meta returns *Moda Latina*, an Italian fashion
page). Then you scroll, screenshot, and write each ad's hook, offer and format into a doc by hand before you can say
what the competitor is betting on.

**Who it's for:** growth and performance marketers, founders who run their own ads, and agencies that brief creative or
pitch new clients.

| | By hand (estimate ¹) | XrayAds (measured, see [evaluation](docs/evaluation.md)) |
| --- | --- | --- |
| One competitor, 4 ad libraries | **60–120 min** | **36 s median** (21–81 s, n = 10 live audits, 37–90 ads each) |
| Same competitor again within 24h | redo it | **1–2 s, 0 credits, 0 AI calls** |
| Compare 5 competitors | 5–10 h | **67 s** (302 ads, 72 AI breakdowns, 5 opportunity ideas) |
| Out-of-pocket cost per audit | your time | **≈ $0.02–0.05** in API costs ² |

¹ Assumes 15–30 min per library to find the advertiser, scroll the active ads and note each one's hook, offer and format.
² Estimated from call counts and list prices, not metered (see [Costs and limits](#costs-and-limits)). Example: an agency
tracking 5 competitors for each of 4 clients, refreshed weekly, does 20 teardowns a week. By hand that's 20–40 hours.
With XrayAds it's about 12 minutes of runs plus reading time, for about $1.

## Features

- **Audit a brand.** Pulls live ads from all four libraries in parallel and ranks them by days running, the one
  performance signal the libraries publish. The AI breaks each ad down (hook, angle, emotional trigger, offer, CTA,
  landing-page promise, format) and writes a cross-platform **playbook**: top hooks and why they work, core offers, and plays ordered by impact.
- **Identity check.** Ads are kept only when their advertiser lands on the brand's own domain. Namesakes are dropped
  with a notice. A **per-platform profile picker** pins the exact Meta page or Google/LinkedIn/TikTok advertiser.
- **Find competitors.** Web search plus ad-library keyword search. Advertisers running ads in your category stream in
  with their evidence.
- **Compare up to 5 competitors.** Leads with **what competitors keep running**: ads live 30+ days with a direct offer or
  buy-now ask (built to sell), long-running ads with no offer and a soft ask (likely brand building), and competitors
  doubling down with 3+ live variants of one hook — plus **where they advertise** and a side-by-side matrix (platforms,
  ads, hooks, **selling angles**, offers, formats). Below the matrix, collapsed: up to five **angles worth testing** (hypotheses, not
  seen or rarely seen in the sampled ads), based on sampled competitor ads and your homepage summary — Compare does not audit your own ads.
- **Index search.** `/app/search` and MCP `search_ads` run full-text search (FTS5) over every ad ever fetched, for 0 credits.
- **Instant reopen.** Recent audits reopen from the index ("0 credits · 0 AI calls"). **Refresh ads** and **Re-analyze** are separate actions.
- **Tracked brands.** Track up to 10 brands and see what launched **this week**. An optional daily refresh fetches ad
  lists only, with no AI, and can post a Slack-compatible webhook digest.
- **Saved ads → creative brief**, a **Brands** page, **"New ≤ 14 days"** badges, and snapshot **diffs** (launched vs stopped).
- **Durable runs.** Every audit is a Cloudflare Workflow. Close the tab and it keeps going, and its URL reopens it.
- **Demo mode.** The full product runs offline with no keys, on six fictional brands.

| Find competitors | Compare: what competitors keep running | Search every saved ad |
| --- | --- | --- |
| ![Find competitors](docs/screenshots/find-competitors.png) | ![Compare: angles competitors may be overlooking](docs/screenshots/compare.png) | ![Index search](docs/screenshots/search.png) |

## How it works

```mermaid
flowchart LR
  UI["Dashboard (/app)"] -- "POST /api/runs" --> W["Hono Worker"]
  MCP["MCP clients (/mcp)"] --> W
  REST["REST + SSE (/api/*)"] --> W
  W -- "dashboard runs" --> WF["Cloudflare Workflow (durable run)"]
  W -- "MCP / REST calls" --> E["Engine"]
  WF --> E
  E -- "1 · cache check (24h)" --> D1[("D1: brands · ads · snapshots · runs · FTS5")]
  E -- "2 · fetch 4 libraries in parallel" --> SC["ScrapeCreators: Meta · Google · LinkedIn · TikTok"]
  SC --> ID["3 · identity check (registrable domain)"]
  ID -- "4 · upsert + snapshot" --> D1
  E -- "5 · per-ad teardown x8 parallel + playbook" --> AI["OpenRouter: DeepSeek V4.1 Flash (JSON + Zod)"]
  AI -- "breakdowns cached per ad" --> D1
  WF -- "events (seq)" --> D1
  D1 -. "SSE, resumable (Last-Event-ID)" .-> UI
```

A platform that fails or rate-limits becomes a status pill and a notice, and the other platforms still render. Before
analysis, the top ads are enriched so the model has real words to read: video transcripts (≤5), Google and TikTok ad
details (≤6 / ≤3), and landing-page text (≤4 pages).

[docs/architecture.md](docs/architecture.md) covers the data model, cache keys and TTLs, durable runs and the watchdog,
and the identity check.

## The AI part

- **Provider and model.** **OpenRouter** by default with `deepseek/deepseek-v4.1-flash-1214` for every call. The client
  ([`ai.ts`](src/worker/core/ai.ts)) works with any OpenAI-compatible endpoint (see [AI provider](#ai-provider)).
- **Calls per audit.** About 24 per-ad breakdowns (≤420 output tokens each) and 1 playbook synthesis. They run in a pool of
  `AI_CONCURRENCY` workers (default 8). Measured: 2.1–2.6 s per breakdown call, 24 ads in 2.5–13 s, playbook in about 3 s.
- **Why a fast open-weight model.** Each breakdown is a short structured extraction that runs about 24 times per audit. A
  flash-tier model keeps the audit under a minute and the AI cost around a cent. Open weights mean many hosts serve
  it: OpenRouter routes between them, and `AI_FALLBACK_MODELS` adds backup models.
- **Structured output.** JSON mode, OpenRouter's `response-healing` plugin, and **Zod** validation
  ([`schemas.ts`](src/shared/schemas.ts)) with per-field defaults. A failed validation gets **one repair retry** with the
  error attached. An ad that still fails is shown *without* a breakdown, never with an invented one.
- **Grounded and honest.** Prompts forbid inventing spend, impressions or ROAS. Every breakdown reports a `confidence`
  (high, medium or low, depending on how much text was available).
- **Caching.** Breakdowns are stored **per ad**, so an ad that is still running is never paid for twice. Playbooks are
  keyed by brand, model, prompt version and an ad-set hash. Re-analyze regenerates them on demand.
- **Also AI-driven.** Discovery has a phrase planner, an evidence classifier (which only labels ids and cites ads it was
  shown) and web-grounded competitor naming (OpenRouter web search, ≤2 searches). The AI also writes compare gaps and saved-ads briefs.

## Quick start (demo mode, zero keys)

Requires Node ≥ 20. You don't need a Cloudflare account or any API keys.

```bash
npm install
npm run db:migrate   # applies migrations/ to a local D1 (SQLite) database
npm start            # builds the dashboard, then runs `wrangler dev`
```

Open **http://localhost:8787/app** and audit `ridgelinesupply.com` (also try `halcyongreens.com` or `beaconhq.com`). For
Find competitors, use `northroot.com`. Without keys, every request falls back to demo fixtures. After the first build,
`npm run dev` restarts the Worker without rebuilding.

## Live mode

```bash
cp .dev.vars.example .dev.vars   # set DEMO_MODE=false and fill in the two keys
npm start
```

| Key | Where to get it |
| --- | --- |
| `SCRAPECREATORS_API_KEY` | [scrapecreators.com](https://scrapecreators.com): ad-library data for all four platforms |
| `OPENROUTER_API_KEY` | [openrouter.ai/keys](https://openrouter.ai/keys) |

Live mode needs **both** keys. If either is missing, responses use demo data and say so (`mode: "demo"` plus a notice).

### AI provider

| Variable | Default | Notes |
| --- | --- | --- |
| `AI_PROVIDER` | `openrouter` | `openrouter` · `fireworks` · `custom`. Any other value is a config error, never a silent switch. |
| `OPENROUTER_API_KEY` | — | Secret, default provider |
| `AI_MODEL` | `deepseek/deepseek-v4.1-flash-1214` | Any OpenRouter model slug |
| `AI_FALLBACK_MODELS` · `AI_PROVIDER_SORT` | — | OpenRouter only: backup models · `throughput` / `latency` / `price` routing |
| `FIREWORKS_API_KEY` · `FIREWORKS_MODEL` | — · `accounts/fireworks/models/deepseek-v4p1-flash-1214` | Optional, with `AI_PROVIDER=fireworks` |
| `AI_BASE_URL` · `AI_API_KEY` · `AI_MODEL` | — | `AI_PROVIDER=custom`: any OpenAI-compatible `/chat/completions` |

Each provider only ever receives its own key. Web search in Find competitors is OpenRouter-only; other providers use
ad-library search alone. All other settings (cache TTL, concurrency, subrequest budget, daily caps, owner key, cron) are
listed in the [configuration reference](docs/architecture.md#configuration-reference).

## Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create xrayads-db          # paste the database_id into wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put SCRAPECREATORS_API_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put ADMIN_KEY          # optional owner bypass key
npm run deploy                             # builds the dashboard, deploys Worker + static assets
```

Durable runs use **Cloudflare Workflows** (binding `RUNS`, created on first deploy) and are built for **Workers Paid**.
On Workers Free, set `SUBREQUEST_BUDGET` to `"48"`. `wrangler.jsonc` ships with daily caps already set (3,000
credits-worth globally, 30 live runs per IP). Set `DEMO_MODE` to `"true"` instead for zero spend.

## Use it from Claude, Cursor or any MCP client

The remote MCP server is at **`https://xrayads.com/mcp`** (Streamable HTTP, stateless). Locally it's `http://localhost:8787/mcp`.

![The API & MCP sheet in the dashboard, with the MCP URL and config](docs/screenshots/mcp.png)

```bash
claude mcp add --transport http xrayads https://xrayads.com/mcp     # Claude Code
```

```jsonc
// Cursor (~/.cursor/mcp.json)
{ "mcpServers": { "xrayads": { "url": "https://xrayads.com/mcp" } } }
// Claude Desktop: Settings → Connectors → Add custom connector with the URL, or:
{ "mcpServers": { "xrayads": { "command": "npx", "args": ["-y", "mcp-remote", "https://xrayads.com/mcp"] } } }
```

| Tool | What it does |
| --- | --- |
| `teardown_brand` | Full audit: fetch, rank, enrich, per-ad breakdown and playbook (JSON + Markdown) |
| `compare_competitors` | Compare up to 5 competitors (auto-discovered or passed): matrix, angles used and angles they may be overlooking |
| `discover_competitors` | Advertisers running ads in your category, with evidence |
| `fetch_brand_ads` · `diff_brand_ads` | Normalized ads, no AI · launched vs stopped since the last snapshot |
| `search_profiles` | Exact Meta page / Google, LinkedIn and TikTok advertiser ids for a name |
| `search_ads` | Full-text search over the index (0 credits) |
| `track_brand` · `whats_new` | Follow a brand · its ads first seen (or stopped) this week (0 credits) |

Prompts: `competitor-teardown`, `winning-hooks-brief`, `market-gap-scan`.

## REST API

Inputs use the same Zod schemas as MCP ([`schemas.ts`](src/shared/schemas.ts)).

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/runs` | Start a durable run: `{ kind: "teardown" \| "compare" \| "discover", input }` → `202` + id, or `200` with the finished result when an identical run finished recently (`reused: true`, 0 credits) |
| `GET` | `/api/runs/:id` · `/api/runs/:id/events` | Result · SSE stream (resumable with `Last-Event-ID`) |
| `POST` | `/api/teardown` · `/api/compare` · `/api/discover` · `/api/ads` · `/api/diff` | Synchronous JSON |
| `POST` | `/api/tools/:name[?format=markdown]` | Any registry tool |
| `GET` | `/api/teardown/stream?brand=…` · `/api/compare/stream?my_domain=…` | Simple SSE streams |
| `GET` | `/api/search?q=…` · `/api/index/stats` | Index search · index size (0 credits) |
| `GET` | `/api/profiles/search?q=…` | Profile picker |
| `GET` `PUT` | `/api/brands` · `/api/brands/:id/profiles` · `/api/brands/:id/track` · `/api/brands/:id/changes` | Brands · saved profiles · track · what's new |
| `POST` | `/api/brief` | Creative brief from saved ads |
| `GET` | `/api/health` · `/api/config` · `/api/tools` | Status · non-secret config · tool registry |

```bash
curl -N 'http://localhost:8787/api/teardown/stream?brand=ridgelinesupply.com&demo=1'
```

## Costs and limits

| | Per audit (estimate) |
| --- | --- |
| ScrapeCreators | ~10–22 credits: 4–8 ad-list pages + ≤14 enrichment lookups (≈ $0.01–0.04 at published pack prices) |
| AI (OpenRouter, DeepSeek V4.1 Flash) | ~25 calls, ~50k input / ~10k output tokens (≈ $0.01) |
| Reopen within 24h, index search, diffs | $0 |

Guardrails for public deployments ([`limits.ts`](src/worker/limits.ts)):
- per-IP daily caps and a global daily credit cap (`LIVE_DAILY_*`), with an owner bypass header (`x-xrayads-key: <ADMIN_KEY>`)
- per-IP burst limits
- a daily cron that prunes old runs, events and usage rows
- `max_ads` (default 24, max 60) bounds AI calls per audit, and `SUBREQUEST_BUDGET` bounds external calls per run.

Anything served from saved results (reopened audits, cached ad lists, search) is never counted. Client IPs are only
stored as salted hashes.

## Limitations and failure cases

- **Coverage differs by platform.** LinkedIn skews B2B. TikTok's library mostly covers ads shown in Europe and was
  empty for most brands we tested. Meta is the richest.
- **Google and TikTok ads often have no copy** (317 of 380 indexed Google ads). Only the top few get a detail lookup.
  The rest are analyzed from format, landing page and preview and marked `low` confidence.
- **Ambiguous names.** If several advertisers share a name and none is confirmed by domain, none are kept. You get
  "pick the exact profile" instead.
- **No spend, impressions or ROAS, by design.** The libraries don't publish them for most ads. Longevity is the only performance signal we report.
- **Data lags and expires.** Library data can lag the platforms, and creative CDN links expire. Cards then fall back to a
  poster built from the ad's own text.
- **Discovery precision.** Discovery sometimes lists individuals or blogs as "direct" matches, and can miss big
  incumbents whose ads don't use category phrases. Sites that block Workers get inferred from the domain name, with a notice.
- **Partial failure, never fake success.** A platform timeout becomes a notice. An AI 402/429 fails the run with a plain
  message. A Workflow that dies is failed by a watchdog.
- **No user accounts.** The API and MCP are open. Public deployments rely on caps and rate limits.

## Testing

```bash
npm test            # Vitest suite (tests/)
npm run typecheck   # tsc for the dashboard, shared code and the worker
npm run build       # production dashboard bundle
```

## Evaluation

[docs/evaluation.md](docs/evaluation.md) has the measured live results:
- 10 audits (median 36 s)
- 2 compares
- 14 Find-competitors runs
- identity-check results before and after the fix (Modal vs Moda Latina)
- AI confidence by platform
- the failures we hit in production

It also has the SQL to recompute every number.

## Project structure

```
migrations/       D1 schema: brands, ads, fetch scopes, snapshots, runs + events, FTS5, usage counters
src/shared/       types, Zod schemas, tool registry, Markdown formatting
src/worker/       Hono app (index.ts), REST + SSE (api.ts), MCP (mcp.ts), durable runs (runs.ts), config (env.ts)
src/worker/core/  engine, discovery, ScrapeCreators client, identity check, AI client, D1 repository, demo fixtures
src/client/       SolidJS dashboard (Vite + Tailwind v4); design system in docs/design.md
tests/            Vitest suite
```

## Built with Fireworks Nexus

XrayAds was built during the Fireworks Ultra-fast Buildathon (Indie track, Open + closed models):

- **Coding agent and models.** Claude Code was the coding agent; [Fireworks Nexus](https://docs.fireworks.ai/nexus) on
  the Nexus Auto option (open and closed models) supplied the models that planned, implemented and tested the worker,
  client and migrations, including the browser tests.
- **Review.** Independent design and code-review passes after every feature; their findings (run-reuse races,
  credit-spend paths, identity edge cases) are fixed in the code.
- **At runtime.** The app's AI goes through one OpenAI-compatible client ([`ai.ts`](src/worker/core/ai.ts)). The hosted demo
  uses OpenRouter. Fireworks serverless works by setting `AI_PROVIDER=fireworks` with `FIREWORKS_API_KEY`; see
  [AI provider](#ai-provider).

## Credits and disclosure

"Kept running · built to sell" and "likely brand building" are labels for the ad's apparent intent and the advertiser's
sustained commitment — not proof of return. We never estimate spend, reach, ROAS or conversions. Angles worth testing are
hypotheses based on sampled competitor ads and your brand positioning. Compare does not audit your own advertising.

- Ad library data (Meta, Google/YouTube, TikTok, LinkedIn) comes from [ScrapeCreators](https://scrapecreators.com).
- Started during buildathon week (Dec 14–20, 2026), built with AI coding assistance as described above.

## License and credits

MIT © XrayAds contributors.
- Ad data: [ScrapeCreators](https://scrapecreators.com) (XrayAds is an independent client, not affiliated).
- AI: [OpenRouter](https://openrouter.ai).
- Runtime: [Cloudflare](https://cloudflare.com) Workers, D1 and Workflows.
- UI: [SolidJS](https://solidjs.com), [solid-ui](https://github.com/stefan-karger/solid-ui) and [Kobalte](https://kobalte.dev).
- Server: [Hono](https://hono.dev) and the [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk).

Ad creatives and trademarks belong to their advertisers. XrayAds only reads public ad-library data.
