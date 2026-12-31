import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toErrorResponse,
} from '@/lib/api-helpers';
import { AvailabilityQuerySchema } from '@/lib/schemas';
import { getTokyoDate } from '@/lib/utils/date';
import type { ItemAvailability } from '@/lib/utils/shortage';
import sql from '@/lib/db';

// 商品ごとに、出荷に使える在庫と、ほかの出荷指示の予定を返す
export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const query = AvailabilityQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) return apiError('商品の指定に誤りがあります', 400, query.error.flatten());
  const { itemIds, orderId } = query.data;

  try {
    const rows = await sql<ItemAvailability[]>`
      SELECT i.id AS "itemId",
             (SELECT COALESCE(SUM(inv.quantity - inv.reserved_qty), 0)::int
              FROM inventory inv
              WHERE inv.warehouse_id = ${user.warehouseId} AND inv.item_id = i.id
                -- 期限切れの在庫はピッキングできない
                AND (inv.expiry_date IS NULL OR inv.expiry_date >= ${getTokyoDate()}::date)
             ) AS "stockQty",
             (SELECT COALESCE(SUM(sol.ordered_qty - sol.picked_qty), 0)::int
              FROM shipping_order_lines sol JOIN shipping_orders so ON so.id = sol.shipping_order_id
              WHERE so.warehouse_id = ${user.warehouseId} AND sol.item_id = i.id
                AND so.status NOT IN ('shipped', 'cancelled')
                ${orderId ? sql`AND so.id <> ${orderId}` : sql``}
             ) AS "plannedQty"
      FROM items i
      WHERE i.tenant_id = ${user.tenantId} AND i.id = ANY(${itemIds})
    `;
    return NextResponse.json(rows);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/inventory/availability]');
  }
}
