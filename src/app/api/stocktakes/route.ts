import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { StocktakeSchema } from '@/lib/schemas';
import sql from '@/lib/db';

// 対象ゾーンの在庫から明細を作り、棚卸を開始する
export async function POST(req: NextRequest) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = StocktakeSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const { zone, targetDate } = parsed.data;

  try {
    const result = await sql.begin(async (tx) => {
      // 同じ棚を含む棚卸が同時に作られないように、倉庫ごとに順番に処理する
      await tx`SELECT 1 FROM warehouses WHERE id = ${user.warehouseId} FOR NO KEY UPDATE`;

      const zoneFilter = zone === null ? tx`` : tx`AND l.zone = ${zone}`;
      const [overlap] = await tx`
        SELECT st.name
        FROM stocktakes st
        JOIN stocktake_lines sl ON sl.stocktake_id = st.id
        JOIN locations l ON l.id = sl.location_id
        WHERE st.warehouse_id = ${user.warehouseId} AND st.status = 'in_progress' ${zoneFilter}
        LIMIT 1
      `;
      if (overlap) {
        throw new BusinessError(`同じ棚を含む棚卸「${overlap.name}」が実施中です`, 409);
      }

      const name = `${zone === null ? '全棚卸' : `${zone}ゾーン棚卸`} ${targetDate}`;
      const [stocktake] = await tx`
        INSERT INTO stocktakes (warehouse_id, name, status, target_date, started_at, created_by)
        VALUES (${user.warehouseId}, ${name}, 'in_progress', ${targetDate}, NOW(), ${user.id})
        RETURNING id
      `;
      const lines = await tx`
        INSERT INTO stocktake_lines (stocktake_id, location_id, item_id, lot_number, system_qty)
        SELECT ${stocktake.id}, inv.location_id, inv.item_id, inv.lot_number, SUM(inv.quantity)
        FROM inventory inv
        JOIN locations l ON l.id = inv.location_id
        WHERE inv.warehouse_id = ${user.warehouseId} AND inv.quantity > 0 ${zoneFilter}
        GROUP BY inv.location_id, inv.item_id, inv.lot_number
      `;
      if (lines.count === 0) throw new BusinessError('対象の在庫がありません', 422);

      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'stocktake', targetId: stocktake.id, targetLabel: name,
        after: { target_date: targetDate, line_count: lines.count },
      });
      return { id: stocktake.id as string, lineCount: lines.count };
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toErrorResponse(err, '[POST /api/stocktakes]');
  }
}
