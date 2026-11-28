-- Coupon codes can be reused once the earlier campaign's coupon has ended.
--   • end_date (was automatic: live_date + 30 days) → coupon_end_date (entered by the user, may be blank).
--     Existing values are kept, so older coupons count as ended 30 days after they went live.
--   • coupon_code is no longer UNIQUE. The rule "one campaign at a time per code" is checked by the
--     server instead (services/campaigns.js, assertCouponRules). A normal index keeps lookups fast.
--
-- SQLite cannot remove UNIQUE from a column, and rebuilding the table would break the history
-- tables' foreign keys (they cannot be switched off inside a migration, and never on D1). So the
-- UNIQUE column is renamed out of the way and emptied, and a new coupon_code column takes its place.
-- old_unique_coupon_code stays in the table, always NULL: SQLite cannot drop a UNIQUE column either.

ALTER TABLE influencer_campaigns RENAME COLUMN coupon_code TO old_unique_coupon_code;
ALTER TABLE influencer_campaigns ADD COLUMN coupon_code TEXT;
UPDATE influencer_campaigns SET coupon_code = old_unique_coupon_code, old_unique_coupon_code = NULL;

ALTER TABLE influencer_campaigns RENAME COLUMN end_date TO coupon_end_date;

CREATE INDEX IF NOT EXISTS idx_campaigns_coupon_code ON influencer_campaigns(coupon_code COLLATE NOCASE);
