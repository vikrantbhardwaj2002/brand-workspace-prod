-- coupon_sales is one row per order (0003), so the old per-row totals are no longer used:
-- coupons applied / redeemed are counted from the orders (services/campaigns.js).
ALTER TABLE coupon_sales DROP COLUMN sale;
ALTER TABLE coupon_sales DROP COLUMN num_of_orders;
ALTER TABLE coupon_sales DROP COLUMN coupon_applied;
