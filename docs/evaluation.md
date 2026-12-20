# Evaluation: live runs against real brands

These are the measured results of the production deployment (https://xrayads.frdn.workers.dev) on
**2026-12-19 and 2026-12-20**, with live ScrapeCreators data and live AI calls. Every number below comes
from the deployment's own D1 database. Each durable run stores its input, its full result and its timings
in the `runs` table, so the figures can be recomputed with the SQL at the end of this page.

## Setup

| | |
| --- | --- |
| Runtime | Cloudflare Workers (Paid) + D1 + Workflows; one Workflow instance per run |
| Ad data | ScrapeCreators: Meta, Google/YouTube, LinkedIn and TikTok ad libraries |
| AI provider | OpenRouter (`AI_PROVIDER=openrouter`) |
| Model | `deepseek/deepseek-v4.1-flash-1214` for every call (per-ad teardown, playbook, gaps, discovery) |
| Config | `AI_CONCURRENCY=8`, `CACHE_TTL_HOURS=24`, `SUBREQUEST_BUDGET=400`, `LIVE_DAILY_RUN_LIMIT=0` |
| Teardown defaults | 30 ads fetched per platform (so a platform shows at most 30), 24 ads analyzed, country `ALL` |
| Client | the dashboard (`/app`), which starts runs via `POST /api/runs` |

Wall time is measured from run creation to the moment the result was committed (`finished_at - created_at`).
It includes Workflow start-up, all ad-library calls, enrichment, every AI call and the final D1 write.

## 1. Teardowns (single brand)

Cold runs, meaning nothing was reused from the 24h index:

| Brand | Ads found | Meta | Google | TikTok | LinkedIn | Wall time | Fetch | AI analysis | Playbook | AI calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| fireworks.ai | 60 | 0 | 30 | 0 | 30 | 35.6 s | 15.2 s | 8.1 s | 3.0 s | 24 |
| baseten.co | 90 | 30 | 30 | 0 | 30 | 41.6 s | 21.3 s | 8.1 s | 3.0 s | 24 |
| modal.com | 37 | 0 ¹ | 30 | 0 | 7 ¹ | 33.0 s | 17.4 s | 4.6 s | 3.0 s | 12 ² |
| mailerlite.com | 89 | 30 | 30 | 0 | 29 | 40.6 s | 17.4 s | 10.3 s | 3.0 s | 24 |
| notion.com | 86 | 30 | 30 | error ³ | 26 | 81.1 s | 58.1 s | 13.0 s | 3.0 s | 24 |
| runpod.io | 59 | 1 | 30 | 0 | 28 | 41.7 s | 20.8 s | 6.9 s | 6.0 s | 24 |
| Feastables (profile picked) | 3 | 0 | 3 | 0 ¹ | 0 | 20.8 s | 8.3 s | 2.5 s | 3.0 s | 2 |
| ridgelinesupply.com ⁴ | 0 | 0 | 0 | 0 | 0 | 9.2 s | 7.5 s | none | none | 0 |

- **Median wall time for a brand with ads: 36 s** (range 21–81 s, n = 10 cold or partly cached runs, including
  runs not shown above).
- AI analysis of 24 ads with 8 parallel workers took **2.5–13 s**. A single per-ad call averaged
  **2.1–2.6 s** depending on platform, so running them in parallel is what keeps the whole teardown under a minute.
- Ad-library fetching is the slowest stage (8–21 s typical, 58 s when TikTok timed out). It runs on all
  four platforms at once.

¹ Identity check at work, see section 3. ² Only 12 ads had readable content after the namesake ads were dropped.
³ TikTok's library didn't respond. The run went ahead with the other three platforms and said so in a notice.
⁴ `ridgelinesupply.com` is a fictional demo brand. Run live, it correctly finds no ads on any platform and skips
the playbook with "No ads were found, so there is no playbook to write yet." It does not make up a result.

## 2. Reopening and repeating work (cache)

| Run | Wall time | AI calls made | Note |
| --- | ---: | ---: | --- |
| fireworks.ai, same input again | 1.7 s | 0 of 24 | ads and breakdowns served from the index |
| fireworks.ai, 36 ads requested | 14.4 s | 12 new, 24 reused | only the extra ads were analyzed |
| mailerlite.com, reopened | 1.7 s | 0 of 30 | |
| notion.com, reopened | 1.2 s | 0 of 25 | |
| notion.com, second run 5 min after the first | 22.9 s | 1 new, 24 reused | Meta, Google and LinkedIn came from saved results; only TikTok was fetched again |
| baseten.co, next day | 36.4 s | 9 new, 16 reused | ads were fetched again; 16 breakdowns of ads still running were reused |

Breakdowns are stored per ad, so an ad that is still running is never paid for twice. Reopening an audit
from the last 24 hours makes **0 ad-library calls and 0 AI calls**.

## 3. Identity check: does "Modal" pull Modal?

Name-based ad-library lookups are loose. Meta, LinkedIn and TikTok match on company names. XrayAds groups
ads by advertiser and keeps a group only if one of its ads lands on the brand's own registrable domain. A
name match is accepted only when exactly one advertiser has that name and none of its ads point to another
website. See `src/worker/core/identity.ts`.

**Before and after, on the same brand (modal.com):**

| | Meta ads counted for modal.com | Where those ads landed |
| --- | ---: | --- |
| Compare run, 19:58 UTC, before the identity check shipped | 30 | `modalatina.it` (21), `api.whatsapp.com` (5), `instagram.com` (4): all from "Moda Latina", an Italian fashion page |
| Teardown, 20:42 UTC, with the identity check | 0 | "No Meta advertiser matched modal.com. Pick the exact profile to include it." |

The same run dropped **23 LinkedIn ads from other companies with a similar name** and kept the 7 that belong to Modal.

Other outcomes we saw:

| Brand | Platform | Outcome |
| --- | --- | --- |
| notion.com | LinkedIn | 4 ads from namesake advertisers left out |
| runpod.io | LinkedIn | 2 ads from namesake advertisers left out |
| mailerlite.com | LinkedIn | 1 ad from a namesake advertiser left out |
| Feastables | TikTok | "No TikTok advertiser matched Feastables. Pick the exact profile to include it." Several advertisers matched the name and none could be confirmed, so none were kept. |
| fireworks.ai | Meta | No ads kept. Name results for "Fireworks" are other businesses. |

The trade-off is intentional. An ambiguous brand shows fewer ads with a clear "pick the exact profile" notice
rather than mixing in someone else's ads. The profile picker (`search_profiles`, `GET /api/profiles/search`)
gets those ads back by exact page or advertiser id.

## 4. Compare (your brand vs competitors)

| My brand | Competitors | Ads found | AI breakdowns | Gaps | Wall time |
| --- | --- | ---: | ---: | ---: | ---: |
| mailchimp.com (US) | Constant Contact 102 · MailerLite 71 · Flodesk 40 | 213 | 30 | 1 | 42.5 s |
| baseten (ALL) | Runpod 60 · Modal 90 ⁵ · Cerebrium 8 · Hugging Face 54 · Nebius 90 | 302 | 72 | 5 | 67.1 s |

Per platform (Meta / Google / TikTok / LinkedIn): Constant Contact 30/30/12/30, MailerLite 11/30/0/30,
Flodesk 8/30/0/2, Runpod 0/30/0/30, Cerebrium 0/2/0/6, Hugging Face 0/30/24/0, Nebius 30/30/0/30.

⁵ This compare ran before the identity check shipped, and its 30 Meta ads for Modal were the namesake ads
described in section 3. Run today, the same compare would exclude them.

## 5. Find competitors (discovery)

The input is a domain, and nothing else. Discovery plans 4 category phrases from the homepage, searches the
Meta and LinkedIn ad libraries for advertisers running ads on them, and lets the AI sort the candidates into
direct and adjacent. The latest run for each input:

| Input | Country | Wall time | Direct | Adjacent | First direct matches |
| --- | --- | ---: | ---: | ---: | --- |
| mailchimp.com | US | 22.7 s | 6 | 6 | Constant Contact, MailerLite, Flodesk |
| brooklinen.com | US | 21.3 s | 5 | 3 | Quince, The Citizenry, Lane Linen |
| barkbox.com | US | 15.6 s | 3 | 1 | Woof Pack, BULLYMAKE |
| cursor.com | US | 42.2 s | 2 | 10 | Claude, Grok Build |
| lovable.dev | US | 22.1 s | 5 | 7 | Blink.new, Superapp |
| gamma.app | US | 24.1 s | 0 | 8 | none (hard niche) |
| doctolib.fr | FR | 22.9 s | 5 | 2 | CompuGroup Medical France, MédiStory |
| hismile.com | AU | 39.8 s | 11 | 1 | Eco Bright Smile, Larineco ⁶ |
| hubspot.com | US | 63.7 s | 4 | 8 | Oracle NetSuite, ProLine |
| allbirds.com | US | 22.1 s | 4 | 4 | Saola Shoes, Nothing New |
| liquiddeath.com | US | 36.9 s | 4 | 3 | Open Water, AHA, Spindrift |
| baseten.co (with web search) | ALL | 36.7 s | 12 | 3 | Fireworks AI, Together AI, Runpod, Modal |

**Median 23.5 s** across 14 inputs (range 15.6–63.7 s). The second-chance search pass, which runs when there
are fewer than 3 direct matches, adds 20–30 s. In the baseten.co row, where web search was available, each
competitor named on the web was checked against the ad libraries. 12 of the 15 listed were confirmed as
running ads right now.

⁶ The direct list for hismile.com still contained "Hismile" itself. Own-brand exclusion has been hardened since
(registrable domain plus squashed page name). Some direct picks are individuals or blogs, for example on hubspot.com
and allbirds.com: discovery precision is good, not perfect.

## 6. What the AI could and couldn't read

Across the 890 ads now in the index (15 brands), each breakdown reports its own confidence:

| Platform | Ads indexed | Ads with no copy | Analyzed | High | Medium | Low | Avg. AI call |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Meta | 204 | 1 | 50 | 35 | 14 | 1 | 2.6 s |
| LinkedIn | 270 | 2 | 69 | 31 | 37 | 1 | 2.5 s |
| Google/YouTube | 380 | 317 | 121 | 31 | 34 | 56 | 2.3 s |
| TikTok | 36 | 33 | 12 | 0 | 2 | 10 | 2.1 s |

Google's list endpoint returns no ad copy (up to 6 ads per teardown get a detail lookup), and TikTok's
library returns none either (up to 3 detail lookups). The model says "low" for those instead of making
up copy. That's the main data-quality limit today.

## 7. Failures seen in production

| What happened | How it was handled |
| --- | --- |
| AI account ran out of credits (HTTP 402), 2 discovery runs | The run failed fast (1.6–2.4 s) with "The AI account is out of credits". No partial result was saved. |
| TikTok library timed out on notion.com | The other 3 platforms rendered, with a notice. The next run fetched only TikTok again. |
| A Workflow instance never finished (demo run) | The watchdog failed it with "This run stopped before it finished. Start it again." so open tabs stopped waiting. |
| Meta response envelope differed from the docs (`searchResults`) | Unknown shapes count as failures and are never cached as "no ads". |
| Subdomains kept as identity (`landing.exercise.com`) | Identity uses the registrable domain from the Public Suffix List (`tldts`). |
| Own brand leaking into its competitor list via a link shortener | Shortener and platform hosts are excluded. Own-brand matching checks both domain and page name. |
| Large Shopify homepages cut off before the body text | HTML cap raised to 1.5 MB. Sites that block Worker traffic (403/429) fall back to inferring from the domain name, with a notice. |

## 8. Demo mode (no keys)

Demo mode uses six fictional fixture brands and simulated latency. With `DEMO_LATENCY=1` a teardown streams 24
ads on 4 platforms, 24 breakdowns and a playbook in about 3 s. The greens-powder compare (`northroot.com`)
returns 4 competitors, 45 ads and 4 gaps in about 2.6 s. These timings are simulated. Use them to check that
the app works end to end, not to judge performance.

## Cost per run (estimate)

Not metered per run. This is derived from the call counts above and list prices at the time of writing:

- **Ad data:** a teardown makes 4–8 ad-list calls (up to 2 pages per platform) plus up to 14 enrichment
  lookups (≤5 transcripts, ≤6 Google details, ≤3 TikTok details), so **about 10–22 ScrapeCreators credits**. At
  ScrapeCreators' published packs (about $1–2 per 1,000 credits) that's **about $0.01–0.04**.
- **AI:** about 25 short JSON calls plus one synthesis call, roughly 50k input and 10k output tokens. At
  DeepSeek V4.1 Flash's OpenRouter prices (cents per million tokens) that's **about $0.01**.
- **Reopening a cached audit: $0.**

## Reproduce

1. **Offline:** `npm install && npm run db:migrate && npm start`, open http://localhost:8787/app and audit
   `ridgelinesupply.com`. Use `npm test` for the automated suite.
2. **Live:** add keys to `.dev.vars` (see the README), then audit any brand from this page. Results will differ
   because ad libraries change daily.
3. **Recompute these tables** from your own deployment's D1:

```sql
-- Live teardowns: ads per platform and stage timings
SELECT json_extract(params_json,'$.input.brand_or_domain') AS brand,
       round((finished_at-created_at)/1000.0,1)            AS wall_s,
       json_extract(result_json,'$.total_ads')               AS ads,
       (SELECT group_concat(json_extract(p.value,'$.platform')||':'||json_extract(p.value,'$.ads'),' ')
          FROM json_each(result_json,'$.platforms') p)       AS per_platform,
       json_extract(result_json,'$.timings')                 AS timings
FROM runs
WHERE kind='teardown' AND status='done' AND json_extract(params_json,'$.demo')=0
ORDER BY created_at;
```

Run it with `npx wrangler d1 execute xrayads-db --remote --command "<sql>"`.
