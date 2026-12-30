import { NextRequest, NextResponse } from 'next/server';
import { requireWarehouseRole, isSessionUser, apiError } from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { PickingSchema } from '@/lib/schemas';
import { getRecordValues } from '@/lib/utils/audit';
import { getTokyoDate } from '@/lib/utils/date';
import { isUuid } from '@/lib/utils/uuid';
import sql from '@/lib/db';
import type { PickingCandidate } from '@/types';

// 明細の商品をピッキングできる在庫を返す。
// 並び順は期限の近い順（FEFO）、期限が同じか無い場合は入荷の古い順（FIFO）。期限切れは末尾にする
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id: orderId } = await params;
  const lineId = PickingSchema.shape.lineId.safeParse(req.nextUrl.searchParams.get('lineId'));
  if (!lineId.success) return apiError('明細の指定に誤りがあります', 400);
  if (!isUuid(orderId)) return apiError('出荷明細が見つかりません', 404);

  const [line] = await sql`
    SELECT sol.item_id
    FROM shipping_order_lines sol
    JOIN shipping_orders so ON so.id = sol.shipping_order_id
    WHERE sol.id = ${lineId.data}
      AND sol.shipping_order_id = ${orderId}
      AND so.warehouse_id = ${user.warehouseId}
  `;
  if (!line) return apiError('出荷明細が見つかりません', 404);

  const candidates = await sql<PickingCandidate[]>`
    SELECT
      inv.id AS "inventoryId",
      l.code AS "locationCode",
      inv.lot_number AS "lotNumber",
      inv.serial_number AS "serialNumber",
      to_char(inv.expiry_date, 'YYYY-MM-DD') AS "expiryDate",
      to_char(inv.received_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD') AS "receivedDate",
      inv.quantity - inv.reserved_qty AS "availableQty",
      COALESCE(inv.expiry_date < ${getTokyoDate()}::date, false) AS "isExpired"
    FROM inventory inv
    JOIN locations l ON l.id = inv.location_id
    WHERE inv.warehouse_id = ${user.warehouseId}
      AND inv.item_id = ${line.item_id}
      AND inv.quantity > inv.reserved_qty
    ORDER BY "isExpired", inv.expiry_date ASC NULLS LAST, inv.received_at ASC, l.code ASC
  `;

  return NextResponse.json(candidates);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id: orderId } = await params;
  const body = await req.json().catch(() => null);
  const parsed = PickingSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  if (!isUuid(orderId)) return apiError('出荷明細が見つかりません', 404);

  const { lineId, pickedQty, inventoryId } = parsed.data;

  try {
    const result = await sql.begin(async (tx) => {
      // 出荷明細を取得
      const [line] = await tx`
        SELECT sol.*, so.warehouse_id, so.status AS order_status, so.order_number,
               (SELECT code FROM items WHERE id = sol.item_id) AS item_code
        FROM shipping_order_lines sol
        JOIN shipping_orders so ON so.id = sol.shipping_order_id
        WHERE sol.id = ${lineId}
          AND sol.shipping_order_id = ${orderId}
          AND so.warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;

      if (!line) throw new Error('NOT_FOUND');
      if (['shipped', 'cancelled'].includes(line.order_status)) {
        throw new Error('ORDER_CLOSED');
      }

      const newPickedQty = Number(line.picked_qty) + pickedQty;
      if (newPickedQty > Number(line.ordered_qty)) {
        throw new Error('QTY_EXCEEDED');
      }

      // 選択された在庫を取得（明細と同じ商品の在庫に限る）
      const [inv] = await tx`
        SELECT id, location_id, lot_number, serial_number, quantity, reserved_qty, version,
               to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, received_at,
               (SELECT code FROM locations WHERE id = location_id) AS location_code,
               COALESCE(expiry_date < ${getTokyoDate()}::date, false) AS is_expired
        FROM inventory
        WHERE id = ${inventoryId}
          AND warehouse_id = ${user.warehouseId}
          AND item_id = ${line.item_id}
        FOR UPDATE
      `;

      if (!inv) throw new Error('INVENTORY_NOT_FOUND');
      if (inv.is_expired) throw new Error('INVENTORY_EXPIRED');
      if (Number(inv.quantity) - Number(inv.reserved_qty) < pickedQty) {
        throw new Error('INSUFFICIENT_INVENTORY');
      }

      // 在庫を減らす
      const [updated] = await tx`
        UPDATE inventory
        SET quantity = quantity - ${pickedQty},
            version = version + 1
        WHERE id = ${inv.id}
          AND version = ${inv.version}
        RETURNING id
      `;
      if (!updated) throw new Error('OPTIMISTIC_LOCK_CONFLICT');

      // 出荷明細を更新。複数の在庫から取った場合、棚とロットは最後の分が残る（全件は在庫履歴に残る）
      const lineStatus = newPickedQty >= Number(line.ordered_qty) ? 'completed' : 'picking';
      await tx`
        UPDATE shipping_order_lines
        SET picked_qty = ${newPickedQty},
            location_id = ${inv.location_id},
            lot_number = ${inv.lot_number},
            status = ${lineStatus}
        WHERE id = ${lineId}
      `;

      // 在庫履歴。期限と入荷日は、出荷指示をキャンセルしたときに元の在庫へ戻すために残す
      await tx`
        INSERT INTO inventory_transactions (
          warehouse_id, item_id, location_id, transaction_type,
          quantity, lot_number, serial_number, expiry_date, stock_received_at,
          reference_type, reference_id, user_id
        ) VALUES (
          ${user.warehouseId}, ${line.item_id}, ${inv.location_id},
          'ship', ${-pickedQty}, ${inv.lot_number}, ${inv.serial_number},
          ${inv.expiry_date}, ${inv.received_at},
          'shipping_order', ${orderId}, ${user.id}
        )
      `;

      // オーダーのステータスを更新
      const pendingLines = await tx`
        SELECT COUNT(*) AS cnt
        FROM shipping_order_lines
        WHERE shipping_order_id = ${orderId}
          AND status != 'completed'
      `;

      if (Number(pendingLines[0].cnt) === 0) {
        await tx`
          UPDATE shipping_orders
          SET status = 'packed'
          WHERE id = ${orderId}
        `;
      } else {
        await tx`
          UPDATE shipping_orders
          SET status = 'picking'
          WHERE id = ${orderId} AND status = 'pending'
        `;
      }

      await recordAudit(tx, req.headers, user, {
        action: 'pick',
        targetType: 'shipping_order', targetId: orderId, targetLabel: line.order_number,
        after: getRecordValues({
          item: line.item_code, location: inv.location_code, quantity: pickedQty,
          lot_number: inv.lot_number, expiry_date: inv.expiry_date,
        }),
      });
      return { success: true, pickedQty: newPickedQty };
    });

    return NextResponse.json(result);
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'NOT_FOUND') return apiError('出荷明細が見つかりません', 404);
    if (msg === 'ORDER_CLOSED') return apiError('この出荷指示は出荷済みまたはキャンセル済みです', 409);
    if (msg === 'QTY_EXCEEDED') return apiError('ピッキング数が必要数を超えています', 422);
    if (msg === 'INVENTORY_NOT_FOUND') return apiError('選択した在庫が見つかりません', 404);
    if (msg === 'INVENTORY_EXPIRED') return apiError('期限切れの在庫はピッキングできません', 422);
    if (msg === 'INSUFFICIENT_INVENTORY') return apiError('在庫が足りません。在庫を選び直してください', 422);
    if (msg === 'OPTIMISTIC_LOCK_CONFLICT') return apiError('在庫が同時に更新されました。もう一度お試しください', 409);
    console.error('[POST /api/shipping/:id/picking]', err);
    return apiError('ピッキングに失敗しました');
  }
}
