import { NextRequest, NextResponse } from 'next/server';
import type { TransactionSql } from 'postgres';
import {
  requireWarehouseRole, isSessionUser, BusinessError, toErrorResponse, type WarehouseUser,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { allocateDifference, type StockRow } from '@/lib/utils/stocktake';
import sql from '@/lib/db';

interface DifferenceLine {
  location_id: string;
  item_id: string;
  lot_number: string | null;
  difference: number;
  location_code: string;
  item_code: string;
}

// 差異を在庫に反映して、棚卸を完了にする
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const { id } = await params;

  try {
    const result = await sql.begin(async (tx) => {
      const [stocktake] = await tx`
        SELECT status, name FROM stocktakes
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!stocktake) throw new BusinessError('棚卸が見つかりません', 404);
      if (stocktake.status !== 'in_progress') {
        throw new BusinessError('この棚卸は実施中ではありません', 409);
      }

      const [uncounted] = await tx`
        SELECT COUNT(*)::int AS cnt FROM stocktake_lines
        WHERE stocktake_id = ${id} AND counted_qty IS NULL
      `;
      if (uncounted.cnt > 0) {
        throw new BusinessError(`カウントしていない明細が${uncounted.cnt}件あります`, 422);
      }

      const lines = await tx<DifferenceLine[]>`
        SELECT sl.location_id, sl.item_id, sl.lot_number, sl.difference,
               l.code AS location_code, i.code AS item_code
        FROM stocktake_lines sl
        JOIN locations l ON l.id = sl.location_id
        JOIN items i ON i.id = sl.item_id
        WHERE sl.stocktake_id = ${id} AND sl.difference <> 0
        ORDER BY l.code, i.code, sl.id
      `;
      for (const line of lines) await applyDifference(tx, user, id, line);

      await tx`
        UPDATE stocktakes SET status = 'completed', completed_at = NOW(), updated_at = NOW()
        WHERE id = ${id}
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'complete', targetType: 'stocktake', targetId: id, targetLabel: stocktake.name,
        after: { adjusted_lines: lines.length },
      });
      return { success: true, adjustedLines: lines.length };
    });
    return NextResponse.json(result);
  } catch (err) {
    return toErrorResponse(err, '[POST /api/stocktakes/:id/complete]');
  }
}

async function applyDifference(
  tx: TransactionSql,
  user: WarehouseUser,
  stocktakeId: string,
  line: DifferenceLine,
): Promise<void> {
  // 在庫がなくなった行（数量0）は後回しにし、ほかに行がない場合だけ使う
  const rows = await tx<StockRow[]>`
    SELECT id, quantity, reserved_qty AS "reservedQty"
    FROM inventory
    WHERE warehouse_id = ${user.warehouseId}
      AND location_id = ${line.location_id} AND item_id = ${line.item_id}
      AND lot_number IS NOT DISTINCT FROM ${line.lot_number}
    ORDER BY expiry_date ASC NULLS LAST, received_at ASC, id
    FOR UPDATE
  `;
  const stocked = rows.filter((r) => r.quantity > 0);
  let changes = allocateDifference(stocked.length > 0 ? stocked : rows, line.difference);

  if (!changes && line.difference > 0) {
    // カウント後に在庫の行がなくなっている場合は、新しい行を作る
    const [created] = await tx`
      INSERT INTO inventory (warehouse_id, location_id, item_id, lot_number, quantity)
      VALUES (
        ${user.warehouseId}, ${line.location_id}, ${line.item_id}, ${line.lot_number}, 0
      )
      RETURNING id
    `;
    changes = [{ id: created.id as string, before: 0, after: line.difference }];
  }
  if (!changes) {
    throw new BusinessError(
      `${line.location_code} の ${line.item_code} は、不足分を在庫から減らせません（引当済み、またはカウント後に出荷済み）。数え直してください`,
      422,
    );
  }

  for (const change of changes) {
    await tx`
      UPDATE inventory SET quantity = ${change.after}, version = version + 1 WHERE id = ${change.id}
    `;
    await tx`
      INSERT INTO inventory_transactions (
        warehouse_id, item_id, location_id, transaction_type, quantity, lot_number,
        before_qty, after_qty, reference_type, reference_id, user_id
      ) VALUES (
        ${user.warehouseId}, ${line.item_id}, ${line.location_id}, 'adjust',
        ${change.after - change.before}, ${line.lot_number},
        ${change.before}, ${change.after}, 'stocktake', ${stocktakeId}, ${user.id}
      )
    `;
  }
}
