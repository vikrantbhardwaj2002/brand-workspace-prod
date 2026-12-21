-- The campaign's City, Mobile, Gender and Language describe the influencer, not an order: renamed so
-- they are not confused with the order's own columns (orders.city / orders.mobile are the customer's
-- and keep their names). The data stays as it is; only the column names change.
--   influencer_campaigns.city     → influencer_city
--   influencer_campaigns.mobile   → influencer_mobile
--   influencer_campaigns.gender   → influencer_gender
--   influencer_campaigns.language → influencer_language

ALTER TABLE influencer_campaigns RENAME COLUMN city TO influencer_city;
ALTER TABLE influencer_campaigns RENAME COLUMN mobile TO influencer_mobile;
ALTER TABLE influencer_campaigns RENAME COLUMN gender TO influencer_gender;
ALTER TABLE influencer_campaigns RENAME COLUMN language TO influencer_language;
