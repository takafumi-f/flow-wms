-- 列を消すと、それまでにピッキングした出荷指示はキャンセルできなくなる
ALTER TABLE inventory_transactions
  DROP COLUMN IF EXISTS expiry_date,
  DROP COLUMN IF EXISTS stock_received_at;
