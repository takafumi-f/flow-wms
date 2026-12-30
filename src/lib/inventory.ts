import type { TransactionSql } from 'postgres';
import { BusinessError } from '@/lib/api-helpers';

// 棚コードから有効な棚のIDを求める。
// 行ロックにより、同じ棚への格納が同時に行われても在庫が二重に作られず、処理中に棚が無効化されることもない
export async function lockActiveLocation(
  tx: TransactionSql,
  warehouseId: string,
  code: string,
): Promise<string> {
  const [location] = await tx`
    SELECT id, is_active FROM locations
    WHERE warehouse_id = ${warehouseId} AND code = ${code}
    FOR NO KEY UPDATE
  `;
  if (!location) throw new BusinessError(`棚「${code}」が見つかりません`, 422);
  if (!location.is_active) throw new BusinessError(`棚「${code}」は無効になっています`, 422);
  return location.id as string;
}

export interface StockEntry {
  warehouseId: string;
  locationId: string;
  itemId: string;
  lotNumber: string | null;
  serialNumber: string | null;
  expiryDate: string | null; // YYYY-MM-DD
  quantity: number;
  receivedAt: Date;
}

// 棚に在庫を加える。商品・ロット・シリアル番号・賞味期限がすべて同じ在庫があれば合算し、入荷日は古い方を残す
export async function addStock(tx: TransactionSql, entry: StockEntry): Promise<void> {
  const [existing] = await tx`
    SELECT id FROM inventory
    WHERE warehouse_id = ${entry.warehouseId}
      AND location_id = ${entry.locationId}
      AND item_id = ${entry.itemId}
      AND lot_number IS NOT DISTINCT FROM ${entry.lotNumber}
      AND serial_number IS NOT DISTINCT FROM ${entry.serialNumber}
      AND expiry_date IS NOT DISTINCT FROM ${entry.expiryDate}
    ORDER BY received_at, id
    LIMIT 1
    FOR UPDATE
  `;

  if (existing) {
    // 在庫が0の行を再利用する場合は、以前の入荷日を引き継がない
    await tx`
      UPDATE inventory
      SET quantity = quantity + ${entry.quantity},
          received_at = CASE WHEN quantity = 0 THEN ${entry.receivedAt}
                             ELSE LEAST(received_at, ${entry.receivedAt}) END,
          version = version + 1
      WHERE id = ${existing.id}
    `;
    return;
  }

  await tx`
    INSERT INTO inventory (
      warehouse_id, location_id, item_id, lot_number, serial_number,
      expiry_date, quantity, reserved_qty, received_at
    ) VALUES (
      ${entry.warehouseId}, ${entry.locationId}, ${entry.itemId},
      ${entry.lotNumber}, ${entry.serialNumber},
      ${entry.expiryDate}, ${entry.quantity}, 0, ${entry.receivedAt}
    )
  `;
}
