-- Durable runs: every teardown / compare / discover is a row here, executed by the RunWorkflow Workflow.
-- Closing the tab doesn't stop the run; reopening its link replays the events and shows the saved result.

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                 -- teardown | compare | discover  (see RunKind in src/shared/types.ts)
  status TEXT NOT NULL,               -- queued | running | done | error | cancelled
  dedupe_key TEXT,                    -- kind + demo + canonical input: an identical in-flight run is reused
  params_json TEXT NOT NULL,          -- { input, demo }
  result_json TEXT,                   -- final result, same shape the API returns
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_runs_dedupe ON runs (dedupe_key, status);
CREATE INDEX IF NOT EXISTS idx_runs_created ON runs (created_at DESC);

-- Append-only event log per run. seq is the SSE event id, so a client can resume with Last-Event-ID.
CREATE TABLE IF NOT EXISTS run_events (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, seq)
);
