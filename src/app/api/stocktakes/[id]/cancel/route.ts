import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import sql from '@/lib/db';

// 在庫を変更せずに、棚卸を中止する
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const { id } = await params;

  try {
    await sql.begin(async (tx) => {
      const [stocktake] = await tx`
        SELECT status, name FROM stocktakes
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!stocktake) throw new BusinessError('棚卸が見つかりません', 404);
      if (stocktake.status !== 'in_progress') {
        throw new BusinessError('この棚卸は実施中ではありません', 409);
      }
      await tx`UPDATE stocktakes SET status = 'cancelled', updated_at = NOW() WHERE id = ${id}`;
      await recordAudit(tx, req.headers, user, {
        action: 'cancel', targetType: 'stocktake', targetId: id, targetLabel: stocktake.name,
      });
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err, '[POST /api/stocktakes/:id/cancel]');
  }
}
