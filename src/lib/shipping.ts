import type { TransactionSql } from 'postgres';
import { BusinessError } from '@/lib/api-helpers';
import { addStock, lockActiveLocation } from '@/lib/inventory';

interface PickedStock {
  item_id: string;
  location_code: string;
  lot_number: string | null;
  serial_number: string | null;
  expiry_date: string | null;
  received_at: Date | null; // 記録を始める前のピッキングにはない
  quantity: number;
}

// 出荷指示のためにピッキングした在庫を、ロット・賞味期限・入荷日を変えずに元の棚へ戻す。
// 取り出した在庫の行は、移動や棚卸で消えていることがあるため、在庫履歴をもとに戻す
export async function returnPickedStock(
  tx: TransactionSql,
  { orderId, warehouseId, userId }: { orderId: string; warehouseId: string; userId: string },
): Promise<void> {
  const [{ picked_qty: pickedQty }] = await tx`
    SELECT COALESCE(SUM(picked_qty), 0)::int AS picked_qty
    FROM shipping_order_lines WHERE shipping_order_id = ${orderId}
  `;

  const stocks = await tx<PickedStock[]>`
    SELECT tr.item_id, l.code AS location_code, tr.lot_number, tr.serial_number,
           to_char(tr.expiry_date, 'YYYY-MM-DD') AS expiry_date,
           tr.stock_received_at AS received_at, -SUM(tr.quantity)::int AS quantity
    FROM inventory_transactions tr
    JOIN locations l ON l.id = tr.location_id
    WHERE tr.warehouse_id = ${warehouseId}
      AND tr.transaction_type = 'ship'
      AND tr.reference_type = 'shipping_order'
      AND tr.reference_id = ${orderId}
    GROUP BY tr.item_id, l.code, tr.lot_number, tr.serial_number, tr.expiry_date, tr.stock_received_at
    ORDER BY l.code
  `;
  const recordedQty = stocks.reduce((sum, s) => sum + s.quantity, 0);
  if (recordedQty !== pickedQty) throw missingRecordError();

  // 在庫移動は棚、在庫の順に行を押さえる。互いに待ち合わないように、先にすべての棚を押さえる
  const locationIds = new Map<string, string>();
  for (const { location_code: code } of stocks) {
    if (!locationIds.has(code)) locationIds.set(code, await lockActiveLocation(tx, warehouseId, code));
  }

  for (const stock of stocks) {
    if (!stock.received_at) throw missingRecordError();
    const locationId = locationIds.get(stock.location_code)!;
    await addStock(tx, {
      warehouseId,
      locationId,
      itemId: stock.item_id,
      lotNumber: stock.lot_number,
      serialNumber: stock.serial_number,
      expiryDate: stock.expiry_date,
      quantity: stock.quantity,
      receivedAt: stock.received_at,
    });
    await tx`
      INSERT INTO inventory_transactions (
        warehouse_id, item_id, location_id, transaction_type, quantity, lot_number, serial_number,
        expiry_date, stock_received_at, reference_type, reference_id, user_id
      ) VALUES (
        ${warehouseId}, ${stock.item_id}, ${locationId}, 'ship_cancel', ${stock.quantity},
        ${stock.lot_number}, ${stock.serial_number},
        ${stock.expiry_date}, ${stock.received_at}, 'shipping_order', ${orderId}, ${userId}
      )
    `;
  }

  await tx`
    UPDATE shipping_order_lines
    SET picked_qty = 0, location_id = NULL, lot_number = NULL, status = 'pending'
    WHERE shipping_order_id = ${orderId}
  `;
}

function missingRecordError(): BusinessError {
  return new BusinessError('取り出した在庫の記録がないため、キャンセルできません', 422);
}
