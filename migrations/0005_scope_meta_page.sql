-- Fetch scopes remember which Meta page they were fetched for, so a name-based fetch never satisfies a request
-- for a specific page id (and vice versa).
ALTER TABLE fetch_scopes ADD COLUMN meta_page_id TEXT;
