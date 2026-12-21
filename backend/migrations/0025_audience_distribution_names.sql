-- Clearer names for the audience profile columns added in 0024 (data unchanged):
--   audience_age → audience_age_distribution    {"18-24": 44.7, ...}  % of audience per age group
--   top_cities   → audience_city_distribution   [{"city": "Pune", "pct": 26}, ...]  % of audience per top city
-- A separate file (not an edit of 0024) so databases that already ran 0024 are renamed too.

ALTER TABLE influencer_campaigns RENAME COLUMN audience_age TO audience_age_distribution;
ALTER TABLE influencer_campaigns RENAME COLUMN top_cities TO audience_city_distribution;
