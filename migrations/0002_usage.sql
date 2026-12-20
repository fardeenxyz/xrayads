-- Global daily counter for live (paid) runs. Backs the optional LIVE_DAILY_RUN_LIMIT cost guardrail:
-- at most N live teardown/compare runs per UTC day, then the API falls back to demo fixtures.
-- Demo runs and cached (D1) reads are never counted. Safe to leave unused (limit = 0).
CREATE TABLE IF NOT EXISTS usage_daily (
  day TEXT PRIMARY KEY,          -- YYYY-MM-DD (UTC)
  live_runs INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);
