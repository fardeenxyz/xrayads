-- 0003: scope the lazy index per brand, platform and country.
--
-- 1. `ads` is keyed on (brand_id, id) instead of id alone. Two brands that surface the same ad
--    (e.g. "ridgeline" and "ridgelinesupply.com") now keep separate rows, analyses and stopped state;
--    before, ON CONFLICT(id) kept whichever brand saved the ad first.
-- 2. `fetch_scopes` records every successful per-platform, per-country fetch, so the 24h cache reuses
--    exactly what was fetched for that platform + country and only fetches what's missing.
-- 3. `snapshots` carry the country they were taken for, so diffs compare like with like.
--
-- SQLite can't change a primary key in place: create the new table, copy, drop the old one, rename.

PRAGMA defer_foreign_keys = true;

CREATE TABLE ads_new (
  id TEXT NOT NULL,                    -- platform:externalAdId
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
  analysis_json TEXT,                  -- cached AI breakdown for this ad (per brand)
  analysis_latency_ms INTEGER,
  PRIMARY KEY (brand_id, id),
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

INSERT INTO ads_new (
  id, external_id, brand_id, platform, status, started_at, ended_at, first_seen_at, last_seen_at,
  copy, headline, cta, landing_url, media_type, format_detail, media_url, thumbnail_url, r2_media_key,
  transcript, ad_library_url, raw_json, analysis_json, analysis_latency_ms
)
SELECT
  id, external_id, brand_id, platform, status, started_at, ended_at, first_seen_at, last_seen_at,
  copy, headline, cta, landing_url, media_type, format_detail, media_url, thumbnail_url, r2_media_key,
  transcript, ad_library_url, raw_json, analysis_json, analysis_latency_ms
FROM ads
WHERE brand_id IN (SELECT id FROM brands);

DROP TABLE ads;
ALTER TABLE ads_new RENAME TO ads;

-- (brand_id, id) is covered by the primary key; this one serves per-platform reads and stopped-marking.
CREATE INDEX IF NOT EXISTS idx_ads_brand_platform ON ads(brand_id, platform, status);

CREATE TABLE IF NOT EXISTS fetch_scopes (
  brand_id TEXT NOT NULL,
  platform TEXT NOT NULL,              -- meta | google | tiktok | linkedin
  country TEXT NOT NULL,               -- 'ALL' or an upper-case ISO-3166 alpha-2 code
  fetched_at TEXT NOT NULL,
  status TEXT NOT NULL,                -- ok | empty (failed fetches are never recorded)
  message TEXT,                        -- the platform status message shown with that result
  region_unfiltered INTEGER NOT NULL DEFAULT 0, -- TikTok: country requested but results not filtered by it
  ad_ids_json TEXT NOT NULL,           -- JSON array of ad ids that fetch returned, in upstream order
  ad_limit INTEGER,                    -- per-platform limit the fetch ran with (a full page may be truncated)
  PRIMARY KEY (brand_id, platform, country),
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE CASCADE
);

ALTER TABLE snapshots ADD COLUMN country TEXT NOT NULL DEFAULT 'ALL';
DROP INDEX IF EXISTS idx_snapshots_brand;
CREATE INDEX IF NOT EXISTS idx_snapshots_brand ON snapshots(brand_id, country, fetched_at DESC);
