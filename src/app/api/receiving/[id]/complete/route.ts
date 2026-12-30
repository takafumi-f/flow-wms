import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import sql from '@/lib/db';

// 残数がある入荷予定を、不足のまま入荷完了にする
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;

  try {
    const result = await sql.begin(async (tx) => {
      const [order] = await tx`
        SELECT status, order_number FROM receiving_orders
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!order) throw new BusinessError('入荷予定が見つかりません', 404);
      if (['completed', 'cancelled'].includes(order.status)) {
        throw new BusinessError('この入荷予定は完了またはキャンセル済みです', 409);
      }

      const [counts] = await tx`
        SELECT COUNT(*) FILTER (WHERE received_qty < ordered_qty)::int AS shortage,
               COALESCE(SUM(received_qty), 0)::int AS received
        FROM receiving_order_lines
        WHERE receiving_order_id = ${id}
      `;
      if (counts.received === 0) {
        throw new BusinessError('検品済みの商品がないため、入荷完了にできません', 422);
      }

      await tx`
        UPDATE receiving_orders SET status = 'completed', received_at = NOW() WHERE id = ${id}
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'complete',
        targetType: 'receiving_order', targetId: id, targetLabel: order.order_number,
        after: { shortage_lines: counts.shortage },
      });
      return { success: true, shortageLines: counts.shortage as number };
    });

    return NextResponse.json(result);
  } catch (err) {
    return toErrorResponse(err, '[POST /api/receiving/:id/complete]');
  }
}
