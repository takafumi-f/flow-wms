import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { StocktakeCountSchema } from '@/lib/schemas';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = StocktakeCountSchema.safeParse(body);
  if (!parsed.success) return apiError('実棚数は0以上の整数で入力してください', 400, parsed.error.flatten());
  const { lineId, countedQty } = parsed.data;

  try {
    const result = await sql.begin(async (tx) => {
      // 確定・中止と同時に記録されないようにする
      const [line] = await tx`
        SELECT st.status, st.name, sl.location_id, sl.item_id, sl.lot_number, sl.counted_qty,
               (SELECT code FROM items WHERE id = sl.item_id) AS item_code,
               (SELECT code FROM locations WHERE id = sl.location_id) AS location_code
        FROM stocktakes st
        JOIN stocktake_lines sl ON sl.stocktake_id = st.id
        WHERE st.id = ${id} AND st.warehouse_id = ${user.warehouseId} AND sl.id = ${lineId}
        FOR SHARE OF st
      `;
      if (!line) throw new BusinessError('棚卸の明細が見つかりません', 404);
      if (line.status !== 'in_progress') throw new BusinessError('この棚卸は実施中ではありません', 409);

      // 棚卸中の入出荷が差異に混ざらないように、帳簿数をカウントした時点の在庫数にする
      const [updated] = await tx`
        UPDATE stocktake_lines
        SET counted_qty = ${countedQty},
            system_qty = (
              SELECT COALESCE(SUM(quantity), 0) FROM inventory
              WHERE warehouse_id = ${user.warehouseId}
                AND location_id = ${line.location_id} AND item_id = ${line.item_id}
                AND lot_number IS NOT DISTINCT FROM ${line.lot_number}
            ),
            counted_by = ${user.id},
            counted_at = NOW()
        WHERE id = ${lineId}
        RETURNING system_qty AS "systemQty", counted_qty AS "countedQty", difference
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'count', targetType: 'stocktake', targetId: id, targetLabel: line.name,
        before: getRecordValues({ counted_qty: line.counted_qty }),
        after: getRecordValues({
          item: line.item_code, location: line.location_code, lot_number: line.lot_number,
          counted_qty: countedQty, system_qty: updated.systemQty,
        }),
      });
      return updated;
    });
    return NextResponse.json(result);
  } catch (err) {
    return toErrorResponse(err, '[POST /api/stocktakes/:id/count]');
  }
}
