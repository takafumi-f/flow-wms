-- 出荷指示のキャンセル時に、取り出した在庫を賞味期限と入荷日を変えずに元の棚へ戻すための列
ALTER TABLE inventory_transactions
  ADD COLUMN IF NOT EXISTS expiry_date DATE,
  ADD COLUMN IF NOT EXISTS stock_received_at TIMESTAMPTZ;
