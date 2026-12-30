import sql from '@/lib/db';
import { isUuid } from '@/lib/utils/uuid';
import type { ReceivingLine } from '@/lib/utils/receiving-inspection';

export interface InspectionLine extends ReceivingLine {
  itemName: string;
  unit: string;
  lotManaged: boolean;
  expiryManaged: boolean;
  lotNumber: string | null;
  expiryDate: string | null;
  recommendedLocation: string | null;
}

export interface InspectionOrder {
  id: string;
  orderNumber: string;
  status: string;
  supplierName: string | null;
  expectedDate: string | null;
  lines: InspectionLine[];
}

// 入荷検品の画面に必要な情報を取得する
export async function getInspectionOrder(
  id: string,
  warehouseId: string,
): Promise<InspectionOrder | null> {
  if (!isUuid(id)) return null;

  const [order] = await sql<Omit<InspectionOrder, 'lines'>[]>`
    SELECT ro.id, ro.order_number AS "orderNumber", ro.status,
           p.name AS "supplierName",
           to_char(ro.expected_date, 'YYYY-MM-DD') AS "expectedDate"
    FROM receiving_orders ro
    LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.id = ${id} AND ro.warehouse_id = ${warehouseId}
  `;
  if (!order) return null;

  // 推奨の格納先: 同じ商品がある棚。なければ、空いているピッキング棚・保管棚
  const lines = await sql<InspectionLine[]>`
    SELECT rol.id, rol.ordered_qty AS "orderedQty", rol.received_qty AS "receivedQty",
           rol.lot_number AS "lotNumber",
           to_char(rol.expiry_date, 'YYYY-MM-DD') AS "expiryDate",
           i.code AS "itemCode", i.name AS "itemName", i.unit, i.barcode,
           i.lot_managed AS "lotManaged", i.expiry_managed AS "expiryManaged",
           COALESCE(
             (SELECT l.code
              FROM inventory inv JOIN locations l ON l.id = inv.location_id
              WHERE inv.warehouse_id = ${warehouseId} AND inv.item_id = rol.item_id
                AND inv.quantity > 0 AND l.is_active
              ORDER BY l.code LIMIT 1),
             (SELECT l.code
              FROM locations l
              WHERE l.warehouse_id = ${warehouseId} AND l.is_active
                AND l.location_type IN ('picking', 'bulk')
                AND NOT EXISTS (
                  SELECT 1 FROM inventory inv WHERE inv.location_id = l.id AND inv.quantity > 0
                )
              ORDER BY l.code LIMIT 1)
           ) AS "recommendedLocation"
    FROM receiving_order_lines rol
    JOIN items i ON i.id = rol.item_id
    WHERE rol.receiving_order_id = ${id}
    ORDER BY rol.created_at, i.code, rol.id
  `;

  return { ...order, lines: [...lines] };
}
