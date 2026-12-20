# Architecture

XrayAds is a single Cloudflare Worker: a Hono app (REST, SSE and MCP), static assets for the SolidJS dashboard, a D1
database and one Workflow class. It has no other servers or queues. Everything below is derived from the code. File
references are relative to `src/worker/` unless noted.

## Request paths

| Caller | Entry | Execution |
| --- | --- | --- |
| Dashboard | `POST /api/runs`, then `GET /api/runs/:id/events` (SSE) | **Durable**: a `runs` row plus a `RunWorkflow` instance (`runs.ts`) |
| MCP clients | `POST /mcp` (stateless Streamable HTTP, JSON responses) | Engine called inside the request (`mcp.ts`) |
| REST clients | `POST /api/teardown`, `/api/tools/:name`, `GET /api/*/stream` | Engine called inside the request (`api.ts`) |
| Cron | `scheduled()` in `index.ts` | Retention (`maintenance.ts`) and the optional tracked-brand refresh (`refresh.ts`) |

Every path calls the same engine (`core/engine.ts`), which reads the same tool registry (`src/shared/tools.ts`) and Zod
input schemas (`src/shared/schemas.ts`). There is no separate business logic per surface.

## Audit pipeline (`engine.ts` → `teardownBrandStream`)

1. **Resolve the brand.** Input becomes `{ id, query, domain, display_name }`. The id is the full normalized domain
   (`ridge.com` ≠ `ridge.io`) or a slug for a bare name. Saved profile picks (`brands.profiles_json`) are applied.
2. **Plan subrequests.** A `SubrequestBudget` (`SUBREQUEST_BUDGET`) is reserved up front for ad-list pages, enrichment,
   landing pages and AI calls. If the plan doesn't fit, the engine trims in this order: enrichment, then extra
   breakdowns, then platforms. It says so in a single notice.
3. **Cache check per scope.** For each platform, a `fetch_scopes` row for (brand, platform, country) is reused when it is
   younger than `CACHE_TTL_HOURS`, the list was complete (or fetched with at least the requested limit), and it was fetched for the same
   **identity** (`auto` or a picked profile id). Only missing scopes are fetched.
4. **Fetch.** Missing platforms run in parallel with `Promise.allSettled` (`core/scrapecreators.ts`): Meta company ads,
   Google company ads by domain (advertiser search first when there's no domain), LinkedIn ads search, and the TikTok ad
   library. Each platform fetches up to 30 ads, with at most 2 pages. Unknown response shapes count as failures and
   are never cached as "empty".
5. **Identity check** (below), then **upsert** into `ads`. Fields are only overwritten with non-null values. A
   **snapshot** is written, and active ads missing from a complete fetch are marked `stopped`.
6. **Rank** by longevity (days running, active first) and pick up to `max_ads` (default 24), spread evenly across platforms.
7. **Enrich** only ads that still need a breakdown: ≤5 video transcripts, ≤6 Google ad details (the list has no copy),
   ≤3 TikTok ad details, and ≤4 landing pages. Landing-page fetches only go to public http(s) hosts: private IPs and
   wildcard-DNS hosts are refused, each redirect hop is re-checked, and bodies are capped.
8. **Analyze** in a bounded pool (`AI_CONCURRENCY`, default 8). Ads with a saved breakdown skip the AI call. An ad
   that ends up with nothing to read emits `analysis_skipped`, so the UI never waits on it.
9. **Synthesize** the playbook (one AI call, cached) and build the Markdown. The result is bounded to about 1.2 MB, trimming
   unanalyzed ads from the tail first.

Compare (`compareCompetitorsStream`) runs discovery (or takes the given competitors), runs up to 5 teardowns in parallel
with the AI pool split between them, then makes one gaps call. Discovery (`core/discovery.ts`) is documented at the
top of that file.

## Identity check (`core/identity.ts`)

Name-based lookups are loose: Meta matches company name, LinkedIn company search, TikTok advertiser name. The brand's
registrable domain (Public Suffix List via `tldts`) is the anchor:

1. Group ads by advertiser id (Meta page, LinkedIn company, TikTok business id).
2. A group belongs to the brand if **any** of its ads lands on the brand's registrable domain. Then the whole group
   counts, because many LinkedIn and TikTok ads carry no link.
3. If no group is confirmed by domain, accept the **single** group whose normalized name equals the brand's, and only
   if none of its ads point at another website. Two or more namesakes are ambiguous, so none are kept.
4. Ads without an advertiser id must each prove themselves by their own link.
5. Profiles picked in the profile search are exact ids and skip the check.

The platform status reports how many were dropped ("23 ads from other advertisers with a similar name left out") or tells the
user to pick the exact profile. See [evaluation.md §3](evaluation.md#3-identity-check-does-modal-pull-modal) for the
measured before and after.

## Data model (D1, `migrations/`)

| Table | Key | Holds |
| --- | --- | --- |
| `brands` | `id` | `query`, `domain`, `display_name`, `last_fetched_at`, `tracked`, `last_refreshed_at`, `profiles_json` (picked profiles) |
| `ads` | `(brand_id, id)`, with `id = platform:externalId` | Normalized ad: status, started/ended, first/last seen, copy, headline, CTA, landing URL, media, transcript, library URL, `raw_json`, **`analysis_json`** (cached breakdown) |
| `fetch_scopes` | `(brand_id, platform, country)` | The cache unit: `fetched_at`, `status` (ok/empty; failures never stored), ad ids in upstream order, `ad_limit`, `meta_page_id`, `identity` |
| `snapshots` | autoincrement | Ad ids seen per (brand, country) fetch. Last 12 kept. Powers `diff_brand_ads`. |
| `analyses` | `cache_key` | Cached AI and derived results (playbooks, gaps, discovery, summaries), with `latency_ms` and Markdown |
| `runs` | `id` (UUID) | kind, status (`queued` / `running` / `done` / `error` / `cancelled`), `dedupe_key`, `params_json`, `result_json`, timestamps |
| `run_events` | `(run_id, seq)` | Append-only progress log. `seq` is the SSE event id. |
| `ads_fts` | rowid = `ads.rowid` | FTS5 over brand, headline, copy, AI hook, angle + offer, CTA, landing URL and transcript. Kept in sync by triggers. |
| `usage_counters` | `(day, scope)` | Live usage: global, per hashed IP, per operation |
| `usage_daily` | `day` | Legacy counter (0002), superseded by `usage_counters` |

## Caching: keys and TTLs

| What | Key | Lifetime |
| --- | --- | --- |
| Ad lists | `fetch_scopes (brand, platform, country)` plus identity | `CACHE_TTL_HOURS` (24h) |
| Per-ad breakdown | `ads.analysis_json` per (brand, ad) | Until the ad's content changes. `fresh` bypasses it. |
| Playbook | `teardown:<brand>:<model>:<PROMPT_VERSION>:<platforms>:<max_ads>:<ad-set hash>` | Content-keyed (a new ad set means a new key) |
| Compare gaps | `gaps:<my-domain>:<model>:<PROMPT_VERSION>:<hash>` | Content-keyed |
| Brand summary (compare) | `summary:<domain>:<model>:<PROMPT_VERSION>` | 24h |
| Discovery result | `discover:<input>:<country>:<platforms>:<model>:<PROMPT_VERSION>` | 24h (empty: 1h; degraded runs never cached) |
| Discovery planner | `plan:<input>:<model>:<PROMPT_VERSION>` | 7 days |
| Ad-library phrase search | `obs3:<platform>:<phrase>:<country>:<mode>` | 24h (empty: 1h; failures never) |
| Web-named competitors | `web2:<input>:<country>:<model>:<PROMPT_VERSION>` | 7 days, only when a search actually ran |
| Reopen a finished run | Identical kind + input + demo flag | Up to 24h: returned as-is with no Workflow, 0 credits and 0 AI calls, unless the caller refreshes |
| In-flight dedupe | `runs.dedupe_key` | 30 min: an identical queued or running run is joined, not duplicated |

Bumping `PROMPT_VERSION` (`core/ai.ts`) invalidates every key above that contains it. Per-ad breakdowns are stored on
the ad row instead. Re-analyze, or `fresh: true`, regenerates them.

## Durable runs (`runs.ts`)

- `POST /api/runs` first checks for a reusable finished run. Otherwise it joins an identical in-flight run, or inserts a
  `queued` row and creates a Workflow instance with the same id.
- `RunWorkflow` has two steps: `start` marks the run as running, and `execute` runs the engine (1 retry, 15 min timeout).
  Engine events go to `run_events` through a serialized queue, so `seq` order always matches emit order. The big
  payloads are compacted: the engine's own `done` event is never stored, and `competitor_done` keeps only a summary.
- **Commit point:** the run flips to `done` and stores `result_json` in a single `UPDATE … WHERE status IN ('queued','running')`.
  A cancelled run can't be overwritten by a late finish, and no client ever sees a half-written result.
- **Events stream** (`GET /api/runs/:id/events`): replays from `Last-Event-ID` or `?after=`, then polls the log every 1 s
  (5 s after 30 s of silence). It sends a keepalive every 10 s and closes after 5 min so the client reconnects with its cursor. The
  terminal `done` or `error` event is generated from the run row.
- **Watchdog** (`reconcileRun`, run on reads and every 15 s while streaming): a run still `queued` after 45 s, or
  `running` with no progress for 10 min, is checked against its Workflow instance. If the instance is missing, errored,
  terminated or complete, the run is failed. Any run older than 30 min is terminated and failed. Inconclusive
  Workflows API errors leave the run alone.

## Index growth plan

The index is **lazy**. Nothing is pre-scraped. Every audit, compare and discovery check writes the ads it saw, so
the index grows with real demand (15 brands and 890 ads after the first day of live testing).

- **Today:**
  - FTS5 search across every saved ad, at 0 credits.
  - Snapshots for diffs.
  - Tracked brands (up to 10), refreshed by the daily cron (`0 6 * * *`) when `TRACKED_REFRESH_ENABLED=1`. The refresh
    fetches ad lists only (no AI), rotates oldest-first, and is capped at `TRACKED_REFRESH_MAX_BRANDS` per day. It can
    post an optional `DIGEST_WEBHOOK_URL` digest.
- **Retention** (`maintenance.ts`, daily cron):
  - run events are dropped after 7 days
  - run results after 14 days (the row stays and explains that it expired)
  - runs after 30 days
  - expired fixed-TTL cache rows
  - usage rows after 60 days

  Brands, ads, snapshots and fetch scopes are the index and are never pruned.
- **Next:**
  - archive creative thumbnails to R2 (the `MEDIA` binding is stubbed in `wrangler.jsonc`) so previews survive CDN expiry
  - group ads by creative across launches
  - cross-brand trend queries over the FTS index (for example, "which offers are rising in this category")
  - per-user API keys in place of IP-based limits

## Guardrails (`limits.ts`)

Three layers, all skipped in demo mode:
1. A per-IP burst limit, using the Workers Rate Limiting bindings `RUN_BURST` and `SEARCH_BURST`.
2. Per-IP daily caps: `LIVE_DAILY_IP_RUN_LIMIT` for audits, compares and discovers, and `LIVE_DAILY_IP_SEARCH_LIMIT` for
   profile lookups and briefs.
3. A global daily cap in credits-worth (`LIVE_DAILY_CREDIT_LIMIT`). The weights are teardown 30, compare 120, discover 50,
   ad fetch 10, lookup 4 and brief 1 (upper-bound estimates of ScrapeCreators credits).

Caps are claimed lazily at the first paid call, so saved results are never counted. `x-xrayads-key: <ADMIN_KEY>` skips
layers 1 and 2. IPs are stored as salted SHA-256 hashes (IPv6 by /64).

## Configuration reference

Secrets go in `.dev.vars` locally and in `wrangler secret put` in production. Public vars go in `wrangler.jsonc` → `vars`.

| Variable | Default | Notes |
| --- | --- | --- |
| `DEMO_MODE` | `false` (`wrangler.jsonc`) | `true` serves fixtures to everyone. Requests can also ask for demo with `?demo=1` / `"demo": true`. |
| `SCRAPECREATORS_API_KEY` | — | Secret. Live ad-library data. |
| `SCRAPECREATORS_BASE_URL` | `https://api.scrapecreators.com` | |
| `AI_PROVIDER` | `openrouter` | `openrouter` · `fireworks` · `custom` |
| `OPENROUTER_API_KEY` | — | Secret (default provider) |
| `AI_MODEL` | `deepseek/deepseek-v4.1-flash-1214` | Model id for the selected provider |
| `AI_FALLBACK_MODELS`, `AI_PROVIDER_SORT` | — | OpenRouter only |
| `FIREWORKS_API_KEY`, `FIREWORKS_MODEL`, `FIREWORKS_BASE_URL` | — | Optional, with `AI_PROVIDER=fireworks` |
| `AI_BASE_URL`, `AI_API_KEY` | — | Required for `AI_PROVIDER=custom` (with `AI_MODEL`) |
| `AI_CONCURRENCY` | `8` | Parallel AI calls (1–16) |
| `CACHE_TTL_HOURS` | `24` | Ad-list freshness and the reopen window |
| `SUBREQUEST_BUDGET` | `400` in `wrangler.jsonc` (code default 48) | External calls one run may plan. Use 48 on Workers Free. |
| `LIVE_DAILY_CREDIT_LIMIT` | `3000` in `wrangler.jsonc` (code default 0 = off) | Global daily cap in credits-worth |
| `LIVE_DAILY_IP_RUN_LIMIT`, `LIVE_DAILY_IP_SEARCH_LIMIT` | `30`, `40` in `wrangler.jsonc` (code default 0 = off) | Per-IP daily caps |
| `ADMIN_KEY` | — | Secret. Owner bypass for the per-IP and burst limits. Also salts the IP hashes. |
| `TRACKED_REFRESH_ENABLED`, `TRACKED_REFRESH_MAX_BRANDS` | `1`, `5` in `wrangler.jsonc` (code default off, 3) | Daily cron refresh of tracked brands |
| `DIGEST_WEBHOOK_URL` | — | Optional Slack-compatible webhook for the tracked-brand digest |
| `DEMO_LATENCY` | `1` | Demo latency multiplier (`0` = instant) |

## Design system

The UI's tokens, type scale, radius rules and components are documented in [design.md](design.md).
