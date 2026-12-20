-- 0008: full-text search over the ad index (GET /api/search, MCP search_ads). Searching reads D1 only: 0 credits.
--
-- `ads_fts` is a regular FTS5 table (it keeps its own copy of the searchable text) whose rowid is the `ads` row's
-- rowid. It is not an external-content table on purpose: the indexed columns are derived (the brand's name from
-- `brands`, the AI hook/angle/offer from `analysis_json`), which external content can't express.
-- Triggers keep it in sync with every write path in d1.ts:
--   * INSERT on ads                      -> index the new row
--   * UPDATE of a searchable column      -> re-index the row (saveAds' ON CONFLICT DO UPDATE fires this too);
--                                           skipped when none of the searchable values actually changed
--   * DELETE on ads (incl. brand cascade) -> drop the row
--   * UPDATE of a brand's name/query/domain -> re-index that brand's ads (the `brand` column)
--
-- Notes for later migrations:
--   * If `ads` is ever rebuilt (create/copy/drop/rename like 0003), its triggers are dropped with it and rowids
--     change: re-run this file's statements (all idempotent) to recreate the triggers and rebuild the index.
--   * D1 can't export a database that contains a virtual table. To `wrangler d1 export`: drop the four
--     ads_fts_* triggers FIRST (with the table gone they would fail every write to `ads`), then `ads_fts`, export,
--     and re-run this file. While the table is missing, search still answers with a slower LIKE scan.

CREATE VIRTUAL TABLE IF NOT EXISTS ads_fts USING fts5(
  brand,        -- brand display name, query and domain
  headline,
  copy,
  hook,         -- AI breakdown: hook
  angle,        -- AI breakdown: angle + offer
  cta,
  landing,      -- landing page URL (the tokenizer splits it into host and path words)
  transcript,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);

CREATE TRIGGER IF NOT EXISTS ads_fts_ai AFTER INSERT ON ads BEGIN
  INSERT INTO ads_fts (rowid, brand, headline, copy, hook, angle, cta, landing, transcript)
  VALUES (
    new.rowid,
    (SELECT TRIM(COALESCE(b.display_name, '') || ' ' || COALESCE(b.query, '') || ' ' || COALESCE(b.domain, '')) FROM brands b WHERE b.id = new.brand_id),
    new.headline,
    new.copy,
    CASE WHEN json_valid(new.analysis_json) THEN json_extract(new.analysis_json, '$.hook') END,
    CASE WHEN json_valid(new.analysis_json)
      THEN TRIM(COALESCE(json_extract(new.analysis_json, '$.angle'), '') || ' ' || COALESCE(json_extract(new.analysis_json, '$.offer'), ''))
    END,
    new.cta,
    new.landing_url,
    new.transcript
  );
END;

CREATE TRIGGER IF NOT EXISTS ads_fts_au AFTER UPDATE OF copy, headline, cta, landing_url, transcript, analysis_json, brand_id ON ads
WHEN old.copy IS NOT new.copy
  OR old.headline IS NOT new.headline
  OR old.cta IS NOT new.cta
  OR old.landing_url IS NOT new.landing_url
  OR old.transcript IS NOT new.transcript
  OR old.analysis_json IS NOT new.analysis_json
  OR old.brand_id IS NOT new.brand_id
BEGIN
  DELETE FROM ads_fts WHERE rowid = old.rowid;
  INSERT INTO ads_fts (rowid, brand, headline, copy, hook, angle, cta, landing, transcript)
  VALUES (
    new.rowid,
    (SELECT TRIM(COALESCE(b.display_name, '') || ' ' || COALESCE(b.query, '') || ' ' || COALESCE(b.domain, '')) FROM brands b WHERE b.id = new.brand_id),
    new.headline,
    new.copy,
    CASE WHEN json_valid(new.analysis_json) THEN json_extract(new.analysis_json, '$.hook') END,
    CASE WHEN json_valid(new.analysis_json)
      THEN TRIM(COALESCE(json_extract(new.analysis_json, '$.angle'), '') || ' ' || COALESCE(json_extract(new.analysis_json, '$.offer'), ''))
    END,
    new.cta,
    new.landing_url,
    new.transcript
  );
END;

CREATE TRIGGER IF NOT EXISTS ads_fts_ad AFTER DELETE ON ads BEGIN
  DELETE FROM ads_fts WHERE rowid = old.rowid;
END;

-- A brand renamed (display name, query or domain) re-indexes its ads' brand column.
CREATE TRIGGER IF NOT EXISTS ads_fts_brand_au AFTER UPDATE OF display_name, query, domain ON brands
WHEN old.display_name IS NOT new.display_name OR old.query IS NOT new.query OR old.domain IS NOT new.domain
BEGIN
  DELETE FROM ads_fts WHERE rowid IN (SELECT rowid FROM ads WHERE brand_id = new.id);
  INSERT INTO ads_fts (rowid, brand, headline, copy, hook, angle, cta, landing, transcript)
  SELECT
    a.rowid,
    TRIM(COALESCE(new.display_name, '') || ' ' || COALESCE(new.query, '') || ' ' || COALESCE(new.domain, '')),
    a.headline,
    a.copy,
    CASE WHEN json_valid(a.analysis_json) THEN json_extract(a.analysis_json, '$.hook') END,
    CASE WHEN json_valid(a.analysis_json)
      THEN TRIM(COALESCE(json_extract(a.analysis_json, '$.angle'), '') || ' ' || COALESCE(json_extract(a.analysis_json, '$.offer'), ''))
    END,
    a.cta,
    a.landing_url,
    a.transcript
  FROM ads a
  WHERE a.brand_id = new.id;
END;

-- Backfill (also the rebuild recipe): index every ad already stored.
DELETE FROM ads_fts;
INSERT INTO ads_fts (rowid, brand, headline, copy, hook, angle, cta, landing, transcript)
SELECT
  a.rowid,
  TRIM(COALESCE(b.display_name, '') || ' ' || COALESCE(b.query, '') || ' ' || COALESCE(b.domain, '')),
  a.headline,
  a.copy,
  CASE WHEN json_valid(a.analysis_json) THEN json_extract(a.analysis_json, '$.hook') END,
  CASE WHEN json_valid(a.analysis_json)
    THEN TRIM(COALESCE(json_extract(a.analysis_json, '$.angle'), '') || ' ' || COALESCE(json_extract(a.analysis_json, '$.offer'), ''))
  END,
  a.cta,
  a.landing_url,
  a.transcript
FROM ads a
LEFT JOIN brands b ON b.id = a.brand_id;
