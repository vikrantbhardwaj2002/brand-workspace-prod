-- Orders are matched to campaigns ignoring capital/small letters (ORDERS_OF_CAMPAIGN in campaigns.js).
-- The old index was case-sensitive, so SQLite could not use it and read the whole orders table per campaign.
DROP INDEX IF EXISTS idx_orders_coupon_code;
CREATE INDEX idx_orders_coupon_code ON orders(coupon_code COLLATE NOCASE);
