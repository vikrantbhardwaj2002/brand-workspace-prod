-- First Cost (Quote): what the influencer quotes per deliverable while we are still profiling,
-- before the final cost (influencer_fee / agency_fee / other_cost) is agreed. Stored as JSON:
--   {"items": [{"deliverable": "YT dedicated", "cost": 80000, "views": 85000}, ...]}
-- CPV (cost ÷ views) is not stored: the app calculates it. NULL = no quote entered.
-- The server checks the contents (shared/quote.js); the database only checks that the text is valid JSON.

ALTER TABLE influencer_campaigns ADD COLUMN quoted_cost_breakdown TEXT
  CHECK (quoted_cost_breakdown IS NULL OR json_valid(quoted_cost_breakdown));
