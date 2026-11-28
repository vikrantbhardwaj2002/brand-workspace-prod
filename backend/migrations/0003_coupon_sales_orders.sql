-- coupon_sales becomes one row per order.
--   • New: order_id, customer_name, user_id (the customer's id in the order system),
--     order_date, booking_date, order_status.
--   • job_created_at is removed. Existing rows keep their date as order_date, so the sales of
--     older campaigns still count.
-- Campaign totals (services/campaigns.js): coupons applied = orders placed (rows),
-- coupons redeemed = orders with status 'ORDER COMPLETED' or 'ORDER FEEDBACK DONE'.

ALTER TABLE coupon_sales ADD COLUMN order_id      TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN user_id       TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN order_date    TEXT;
ALTER TABLE coupon_sales ADD COLUMN booking_date  TEXT;
ALTER TABLE coupon_sales ADD COLUMN order_status  TEXT NOT NULL DEFAULT '';

UPDATE coupon_sales SET order_date = job_created_at;
ALTER TABLE coupon_sales DROP COLUMN job_created_at;
