-- More order details from the order system, stored as they come (text, blank when not given).
ALTER TABLE coupon_sales ADD COLUMN payment_source     TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN additional_comment TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN action_type        TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN reason             TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN feedback           TEXT NOT NULL DEFAULT '';
ALTER TABLE coupon_sales ADD COLUMN mobile             TEXT NOT NULL DEFAULT '';
