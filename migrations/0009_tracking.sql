-- 0009: track a brand → see what's new.
-- `brands.tracked` (from 0001) marks brands the Cron refresh re-fetches (ad lists only, no AI).
-- last_refreshed_at: when the tracked refresh last checked the brand (the cron rotates oldest-first under its cap).
ALTER TABLE brands ADD COLUMN last_refreshed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_brands_tracked ON brands(tracked, last_refreshed_at);

-- "New this week" reads a brand's ads by first sighting (the brand's first fetch is the baseline).
CREATE INDEX IF NOT EXISTS idx_ads_brand_first_seen ON ads(brand_id, first_seen_at);
