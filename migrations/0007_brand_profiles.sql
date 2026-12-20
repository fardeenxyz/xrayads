-- Exact profiles picked for a brand in the profile search (JSON: { meta: {id,name}, google: …, linkedin: …, tiktok: … }).
-- Remembered so the next teardown of that brand fetches the same exact profiles without picking again.
ALTER TABLE brands ADD COLUMN profiles_json TEXT;
