-- XrayAds lazy index. Grows organically from real user searches — nothing is pre-scraped.
-- All timestamps are ISO-8601 UTC strings.

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY,                 -- slug derived from domain or query
  query TEXT NOT NULL,                 -- what the user typed
  domain TEXT,
  display_name TEXT,
  last_fetched_at TEXT,
  tracked INTEGER NOT NULL DEFAULT 0,  -- 1 = refresh daily via Cron Trigger (hosted alerts)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,                 -- platform:externalAdId
  external_id TEXT,                    -- the platform's own ad id
  brand_id TEXT NOT NULL,
  platform TEXT NOT NULL,              -- meta | google | tiktok | linkedin
  status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT,
  ended_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  copy TEXT,
  headline TEXT,
  cta TEXT,
  landing_url TEXT,
  media_type TEXT,                     -- video | image | carousel | text | unknown
  format_detail TEXT,                  -- human format hint, e.g. "Video · 0:22"
  media_url TEXT,
  thumbnail_url TEXT,
  r2_media_key TEXT,
  transcript TEXT,
  ad_library_url TEXT,
  raw_json TEXT,
  analysis_json TEXT,                  -- cached Fireworks breakdown for this ad
  analysis_latency_ms INTEGER,
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ads_brand ON ads(brand_id);
CREATE INDEX IF NOT EXISTS idx_ads_brand_platform ON ads(brand_id, platform);

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  ad_ids_json TEXT NOT NULL,           -- JSON array of ad ids seen in this fetch
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_snapshots_brand ON snapshots(brand_id, fetched_at DESC);

CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cache_key TEXT NOT NULL UNIQUE,      -- e.g. ad:<sha256> | teardown:<brand>:<model>:<prompt>
  created_at TEXT NOT NULL,
  latency_ms INTEGER,
  result_json TEXT NOT NULL,
  markdown TEXT
);
