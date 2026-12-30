import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { addStock, lockActiveLocation } from '@/lib/inventory';
import { InspectSchema } from '@/lib/schemas';
import { getRecordValues } from '@/lib/utils/audit';
import { getInspectionError, getRemainingQty } from '@/lib/utils/receiving-inspection';
import sql from '@/lib/db';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id: orderId } = await params;
  const body = await req.json().catch(() => null);
  const parsed = InspectSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());

  const { lineId, scannedQty, locationCode } = parsed.data;
  const lotNumber = parsed.data.lotNumber || null;
  const expiryDate = parsed.data.expiryDate ?? null;

  try {
    const result = await sql.begin(async (tx) => {
      const [line] = await tx`
        SELECT rol.item_id, rol.ordered_qty, rol.received_qty, ro.status AS order_status,
               ro.order_number, i.code AS item_code, i.lot_managed, i.expiry_managed
        FROM receiving_order_lines rol
        JOIN receiving_orders ro ON ro.id = rol.receiving_order_id
        JOIN items i ON i.id = rol.item_id
        WHERE rol.id = ${lineId}
          AND rol.receiving_order_id = ${orderId}
          AND ro.warehouse_id = ${user.warehouseId}
        FOR UPDATE OF rol, ro
      `;
      if (!line) throw new BusinessError('入荷明細が見つかりません', 404);
      if (['completed', 'cancelled'].includes(line.order_status)) {
        throw new BusinessError('この入荷予定は完了またはキャンセル済みです', 409);
      }

      const inputError = getInspectionError(
        {
          lotManaged: line.lot_managed,
          expiryManaged: line.expiry_managed,
          remainingQty: getRemainingQty({
            orderedQty: line.ordered_qty,
            receivedQty: line.received_qty,
          }),
        },
        { quantity: scannedQty, lotNumber, expiryDate },
      );
      if (inputError) throw new BusinessError(inputError, 422);

      const locationId = await lockActiveLocation(tx, user.warehouseId, locationCode);

      // 予定のロットと期限は残し、予定にない場合だけ検品した値を入れる（検品ごとのロットは在庫履歴に残る）
      const receivedQty = Number(line.received_qty) + scannedQty;
      await tx`
        UPDATE receiving_order_lines
        SET received_qty = ${receivedQty},
            location_id = ${locationId},
            lot_number = COALESCE(lot_number, ${lotNumber}),
            expiry_date = COALESCE(expiry_date, ${expiryDate})
        WHERE id = ${lineId}
      `;

      await addStock(tx, {
        warehouseId: user.warehouseId,
        locationId,
        itemId: line.item_id,
        lotNumber,
        serialNumber: null,
        expiryDate,
        quantity: scannedQty,
        receivedAt: new Date(),
      });

      await tx`
        INSERT INTO inventory_transactions (
          warehouse_id, item_id, location_id, transaction_type,
          quantity, lot_number, reference_type, reference_id, user_id
        ) VALUES (
          ${user.warehouseId}, ${line.item_id}, ${locationId},
          'receive', ${scannedQty}, ${lotNumber},
          'receiving_order', ${orderId}, ${user.id}
        )
      `;

      // 全明細が予定数に達したら入荷完了にする
      const [order] = await tx`
        UPDATE receiving_orders ro
        SET status = CASE WHEN r.is_open THEN 'in_progress' ELSE 'completed' END,
            received_at = CASE WHEN r.is_open THEN ro.received_at ELSE NOW() END
        FROM (
          SELECT EXISTS (
            SELECT 1 FROM receiving_order_lines
            WHERE receiving_order_id = ${orderId} AND received_qty < ordered_qty
          ) AS is_open
        ) r
        WHERE ro.id = ${orderId}
        RETURNING ro.status
      `;

      await recordAudit(tx, req.headers, user, {
        action: 'inspect',
        targetType: 'receiving_order', targetId: orderId, targetLabel: line.order_number,
        after: getRecordValues({
          item: line.item_code, location: locationCode, quantity: scannedQty,
          lot_number: lotNumber, expiry_date: expiryDate,
          status: order.status === 'completed' ? order.status : null,
        }),
      });
      return { success: true, receivedQty, orderStatus: order.status as string };
    });

    return NextResponse.json(result);
  } catch (err) {
    return toErrorResponse(err, '[POST /api/receiving/:id/inspect]');
  }
}
