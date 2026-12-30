import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toErrorResponse,
} from '@/lib/api-helpers';
import { toLikePattern } from '@/lib/utils/search';
import sql from '@/lib/db';
import type { InventoryDetail } from '@/types';

// 棚単位の在庫を検索する。棚コード・バーコードは完全一致、商品コード・商品名は部分一致
export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('viewer');
  if (!isSessionUser(user)) return user;

  const q = req.nextUrl.searchParams.get('q')?.trim();
  if (!q) return apiError('検索する文字を入力してください', 400);
  const pattern = toLikePattern(q);

  try {
    const rows = await sql<InventoryDetail[]>`
      SELECT inv.id, i.code AS "itemCode", i.name AS "itemName", i.unit,
             l.code AS "locationCode",
             inv.lot_number AS "lotNumber", inv.serial_number AS "serialNumber",
             to_char(inv.expiry_date, 'YYYY-MM-DD') AS "expiryDate",
             inv.quantity - inv.reserved_qty AS "availableQty"
      FROM inventory inv
      JOIN items i ON i.id = inv.item_id
      JOIN locations l ON l.id = inv.location_id
      WHERE inv.warehouse_id = ${user.warehouseId}
        AND inv.quantity > inv.reserved_qty
        AND (l.code = ${q} OR i.barcode = ${q}
             OR i.code ILIKE ${pattern} OR i.name ILIKE ${pattern})
      ORDER BY l.code, i.code, inv.expiry_date NULLS LAST, inv.received_at, inv.id
      LIMIT 50
    `;
    return NextResponse.json(rows);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/inventory/detail]');
  }
}
