-- The exact identity a platform scope was fetched for: a picked profile ("google:AR123", "linkedin:157238",
-- "tiktok:7078…", "meta:51212…") or "auto" (looked up by domain / name). A scope only satisfies a request
-- for the same identity, so a name-based fetch never stands in for a picked profile (or the reverse).
ALTER TABLE fetch_scopes ADD COLUMN identity TEXT;
