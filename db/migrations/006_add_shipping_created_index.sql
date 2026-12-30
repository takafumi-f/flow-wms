-- 出荷指示の登録のたびに、今月の受注数を数えるため
CREATE INDEX IF NOT EXISTS idx_shipping_orders_warehouse_created ON shipping_orders(warehouse_id, created_at);
