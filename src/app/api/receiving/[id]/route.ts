import { NextRequest, NextResponse } from 'next/server';
import {
  requireSession, requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { getChanges } from '@/lib/utils/audit';
import { isUuid } from '@/lib/utils/uuid';
import sql from '@/lib/db';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  if (!isUuid(id)) return apiError('Not found', 404);

  const [order] = await sql`
    SELECT ro.*, p.name AS supplier_name
    FROM receiving_orders ro
    LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.id = ${id}
      AND ro.warehouse_id = ${user.warehouseId!}
  `;

  if (!order) return apiError('Not found', 404);

  const lines = await sql`
    SELECT rol.*, i.code AS item_code, i.name AS item_name, i.unit,
           l.code AS location_code
    FROM receiving_order_lines rol
    JOIN items i ON i.id = rol.item_id
    LEFT JOIN locations l ON l.id = rol.location_id
    WHERE rol.receiving_order_id = ${id}
    ORDER BY rol.created_at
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

  // ほかの状態への変更は、検品（inspect）と入荷完了（complete）のAPIだけで行う
  if (body.status && body.status !== 'cancelled') {
    return apiError('Invalid status', 400);
  }

  try {
    const updated = await sql.begin(async (tx) => {
      // 確定の処理と同時に行われても、確定後の状態を変えないように行を押さえる
      const [order] = await tx`
        SELECT * FROM receiving_orders
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!order) throw new BusinessError('入荷予定が見つかりません', 404);
      if (['completed', 'cancelled'].includes(order.status)) {
        throw new BusinessError('完了またはキャンセル済みの入荷予定は更新できません', 422);
      }

      // 検品した分は在庫に登録済みのため、キャンセルすると在庫と食い違う
      if (body.status) {
        const [inspected] = await tx`
          SELECT 1 FROM receiving_order_lines
          WHERE receiving_order_id = ${id} AND received_qty > 0
          LIMIT 1
        `;
        if (inspected) {
          throw new BusinessError(
            '検品を始めた入荷予定はキャンセルできません。不足のまま入荷完了にしてください', 422,
          );
        }
      }

      const [row] = await tx`
        UPDATE receiving_orders
        SET status = COALESCE(${body.status ?? null}, status),
            note = COALESCE(${body.note ?? null}, note)
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: body.status ? 'cancel' : 'update',
        targetType: 'receiving_order', targetId: id, targetLabel: row.order_number,
        ...getChanges(order, row),
      });
      return row;
    });
    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/receiving/:id]');
  }
}
