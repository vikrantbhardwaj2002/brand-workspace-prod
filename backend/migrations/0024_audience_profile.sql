-- The influencer's audience profile, stored as JSON on the campaign (filtering and sorting run in the browser).
--   audience_age: {"18-24": 44.7, "25-34": 35.1, ...}  share of audience per age group (13-17, 18-24, 25-34,
--                 35-44, 45-54, 55+); a group that was not entered is left out. NULL = nothing entered.
--   top_cities:   [{"city": "Pune", "pct": 26}, ...]   up to 5 cities, biggest share first. NULL = none entered.
-- The server checks the contents (campaigns.js); the database only checks that the text is valid JSON.

ALTER TABLE influencer_campaigns ADD COLUMN audience_age TEXT CHECK (audience_age IS NULL OR json_valid(audience_age));
ALTER TABLE influencer_campaigns ADD COLUMN top_cities TEXT CHECK (top_cities IS NULL OR json_valid(top_cities));
