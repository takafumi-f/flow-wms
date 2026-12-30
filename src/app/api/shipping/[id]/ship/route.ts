import { NextRequest, NextResponse } from 'next/server';
import { requireWarehouseRole, isSessionUser, apiError } from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { ShipSchema } from '@/lib/schemas';
import { getChanges } from '@/lib/utils/audit';
import { getShipBlockReason, type ShipBlockReason } from '@/lib/utils/shipping-inspection';
import { isUuid } from '@/lib/utils/uuid';
import sql from '@/lib/db';

const BLOCK_RESPONSES: Record<ShipBlockReason, { message: string; status: number }> = {
  ORDER_CLOSED: { message: 'この出荷指示は出荷済みまたはキャンセル済みです', status: 409 },
  PICKING_INCOMPLETE: { message: 'ピッキングが完了していません', status: 422 },
  INSPECTION_INCOMPLETE: { message: '検品数が出荷数と一致していません', status: 422 },
};

// 出荷確定。在庫はピッキング時に減算済みのため、ここでは減算しない
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = ShipSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  if (!isUuid(id)) return apiError('出荷指示が見つかりません', 404);

  const { shippingCarrier, trackingNumber, lines: inspectedLines } = parsed.data;
  const inspected = Object.fromEntries(inspectedLines.map((l) => [l.lineId, l.inspectedQty]));

  try {
    return await sql.begin(async (tx) => {
      const [order] = await tx`
        SELECT status, order_number, shipping_carrier, tracking_number
        FROM shipping_orders
        WHERE id = ${id}
          AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!order) return apiError('出荷指示が見つかりません', 404);

      const lines = await tx`
        SELECT id, ordered_qty, picked_qty
        FROM shipping_order_lines
        WHERE shipping_order_id = ${id}
      `;

      const reason = getShipBlockReason(
        order.status,
        lines.map((l) => ({
          id: l.id,
          orderedQty: Number(l.ordered_qty),
          pickedQty: Number(l.picked_qty),
        })),
        inspected,
      );
      if (reason) return apiError(BLOCK_RESPONSES[reason].message, BLOCK_RESPONSES[reason].status);

      const [updated] = await tx`
        UPDATE shipping_orders
        SET status = 'shipped',
            shipped_at = NOW(),
            shipping_carrier = ${shippingCarrier ?? null},
            tracking_number = ${trackingNumber || null}
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'ship',
        targetType: 'shipping_order', targetId: id, targetLabel: order.order_number,
        ...getChanges(order, updated),
      });
      return NextResponse.json(updated);
    });
  } catch (err) {
    console.error('[POST /api/shipping/:id/ship]', err);
    return apiError('出荷確定に失敗しました');
  }
}
