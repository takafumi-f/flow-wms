import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { addStock, lockActiveLocation } from '@/lib/inventory';
import { InventoryMoveSchema } from '@/lib/schemas';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = InventoryMoveSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());

  const { inventoryId, toLocationCode, quantity } = parsed.data;
  const note = parsed.data.note || null;

  try {
    await sql.begin(async (tx) => {
      const toLocationId = await lockActiveLocation(tx, user.warehouseId, toLocationCode);

      const [src] = await tx`
        SELECT id, item_id, location_id, lot_number, serial_number,
               to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, received_at,
               quantity - reserved_qty AS available_qty,
               (SELECT code FROM items WHERE id = item_id) AS item_code,
               (SELECT code FROM locations WHERE id = location_id) AS location_code
        FROM inventory
        WHERE id = ${inventoryId} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!src) throw new BusinessError('移動元の在庫が見つかりません。検索し直してください', 404);
      if (src.location_id === toLocationId) {
        throw new BusinessError('移動元と異なる棚を指定してください', 400);
      }
      if (src.available_qty < quantity) {
        throw new BusinessError(`移動できる在庫が足りません（有効在庫: ${src.available_qty}）`, 422);
      }

      // 移動元を減らし、0になった在庫は削除する
      await tx`
        UPDATE inventory SET quantity = quantity - ${quantity}, version = version + 1
        WHERE id = ${src.id}
      `;
      await tx`DELETE FROM inventory WHERE id = ${src.id} AND quantity = 0`;

      await addStock(tx, {
        warehouseId: user.warehouseId,
        locationId: toLocationId,
        itemId: src.item_id,
        lotNumber: src.lot_number,
        serialNumber: src.serial_number,
        expiryDate: src.expiry_date,
        quantity,
        receivedAt: src.received_at,
      });

      // 在庫履歴（移動元のマイナスと移動先のプラス）
      await tx`
        INSERT INTO inventory_transactions (
          warehouse_id, item_id, location_id, transaction_type, quantity,
          lot_number, serial_number, reference_type, user_id, note
        ) VALUES
          (${user.warehouseId}, ${src.item_id}, ${src.location_id}, 'move', ${-quantity},
           ${src.lot_number}, ${src.serial_number}, 'move', ${user.id}, ${note}),
          (${user.warehouseId}, ${src.item_id}, ${toLocationId}, 'move', ${quantity},
           ${src.lot_number}, ${src.serial_number}, 'move', ${user.id}, ${note})
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'move', targetType: 'inventory', targetId: inventoryId, targetLabel: src.item_code,
        after: getRecordValues({
          from_location: src.location_code, to_location: toLocationCode, quantity,
          lot_number: src.lot_number, expiry_date: src.expiry_date, note,
        }),
      });
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err, '[POST /api/inventory/move]');
  }
}
