-- 0010: usage counters behind the public-deployment guardrails (src/worker/limits.ts).
-- Every live (paid) operation is recorded here, whether or not a cap is set:
--   scope 'global'                 all live operations today; `units` is checked against LIVE_DAILY_CREDIT_LIMIT
--   scope 'ip:<hash>:run'          one network's audits / discovers / compares today, in run slots (`ops`:
--                                  audit 1, discover 2, compare 4) vs LIVE_DAILY_IP_RUN_LIMIT
--   scope 'ip:<hash>:search'       one network's profile lookups + briefs today (`ops`) vs LIVE_DAILY_IP_SEARCH_LIMIT
--   scope 'op:<kind>:<caller>'     per-operation totals by caller kind (public / admin / system), never capped
-- `units` are upper-bound ScrapeCreators credits (see OP_CREDITS). IPs are stored only as salted SHA-256 hashes.
-- Rows older than 60 days are pruned by the daily Cron Trigger (src/worker/maintenance.ts).
-- Replaces usage_daily (0002), which only counted when a limit was set.
CREATE TABLE IF NOT EXISTS usage_counters (
  day TEXT NOT NULL,                 -- YYYY-MM-DD (UTC)
  scope TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 0,
  ops INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (day, scope)
);
