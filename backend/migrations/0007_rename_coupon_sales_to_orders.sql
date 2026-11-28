-- coupon_sales holds one row per order (since 0003), so it is renamed to orders.
-- Rows, columns and data stay as they are; nothing else links to this table.
ALTER TABLE coupon_sales RENAME TO orders;

DROP INDEX IF EXISTS idx_coupon_sales_code;
CREATE INDEX IF NOT EXISTS idx_orders_coupon_code ON orders(coupon_code);
