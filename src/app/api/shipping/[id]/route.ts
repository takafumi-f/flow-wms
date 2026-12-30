import { NextRequest, NextResponse } from 'next/server';
import {
  requireSession, requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import sql from '@/lib/db';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const { id } = await params;

  const [order] = await sql`
    SELECT so.*, p.name AS customer_name
    FROM shipping_orders so
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id}
      AND so.warehouse_id = ${user.warehouseId!}
  `;

  if (!order) return apiError('Not found', 404);

  const lines = await sql`
    SELECT sol.*, i.code AS item_code, i.name AS item_name, i.unit,
           l.code AS location_code
    FROM shipping_order_lines sol
    JOIN items i ON i.id = sol.item_id
    LEFT JOIN locations l ON l.id = sol.location_id
    WHERE sol.shipping_order_id = ${id}
    ORDER BY sol.created_at, sol.id
  `;

  return NextResponse.json({ ...order, lines });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body) return apiError('Invalid body', 400);

  // 出荷済みへの変更は、ピッキングと検品を確認する POST /api/shipping/[id]/ship で行う
  const allowedStatuses = ['pending', 'picking', 'packed', 'cancelled'];
  if (body.status && !allowedStatuses.includes(body.status)) {
    return apiError('Invalid status', 400);
  }

  try {
    const updated = await sql.begin(async (tx) => {
      // 確定の処理と同時に行われても、確定後の状態を変えないように行を押さえる
      const [order] = await tx`
        SELECT status FROM shipping_orders
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!order) throw new BusinessError('出荷指示が見つかりません', 404);
      if (body.status && ['shipped', 'cancelled'].includes(order.status)) {
        throw new BusinessError('出荷済みまたはキャンセル済みの出荷指示は、状態を変更できません', 422);
      }

      const [row] = await tx`
        UPDATE shipping_orders
        SET status = COALESCE(${body.status ?? null}, status),
            tracking_number = COALESCE(${body.trackingNumber ?? null}, tracking_number)
        WHERE id = ${id}
        RETURNING *
      `;
      return row;
    });
    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/shipping/:id]');
  }
}
