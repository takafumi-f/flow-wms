import { BusinessError } from '@/lib/api-helpers';
import sql from '@/lib/db';
import { getTokyoDate } from '@/lib/utils/date';
import { suggestPicks, type PickingStock } from '@/lib/utils/picking-list';
import { isUuid } from '@/lib/utils/uuid';
import type { ShippingStatus } from '@/types';

interface DocumentOrder {
  id: string;
  orderNumber: string;
  status: ShippingStatus;
  priority: number;
  requiredDate: string | null;
  shippedAt: Date | null;
  note: string | null;
  recipient: string | null;
  postalCode: string | null;
  address: string | null;
  tel: string | null;
}

interface DocumentItem {
  itemCode: string;
  itemName: string;
  unit: string;
  lotNumber: string | null;
  expiryDate: string | null;
  quantity: number;
}

export interface PickingList extends DocumentOrder {
  rows: (DocumentItem & { locationCode: string | null })[];
}

export interface DeliveryNote extends DocumentOrder {
  deliveryDate: string;
  sender: { company: string; warehouse: string; address: string | null; tel: string | null };
  rows: DocumentItem[];
}

async function getOrder(id: string, warehouseId: string): Promise<DocumentOrder> {
  const [order] = isUuid(id)
    ? await sql<DocumentOrder[]>`
        SELECT so.id, so.order_number AS "orderNumber", so.status, so.priority, so.note,
               to_char(so.required_date, 'YYYY-MM-DD') AS "requiredDate", so.shipped_at AS "shippedAt",
               COALESCE(NULLIF(so.ship_to_name, ''), p.name) AS recipient,
               so.ship_to_postal AS "postalCode", so.ship_to_address AS address, so.ship_to_tel AS tel
        FROM shipping_orders so
        LEFT JOIN partners p ON p.id = so.customer_id
        WHERE so.id = ${id} AND so.warehouse_id = ${warehouseId}
      `
    : [];
  if (!order) throw new BusinessError('出荷指示が見つかりません', 404);
  if (order.status === 'cancelled') throw new BusinessError('キャンセル済みの出荷指示は印刷できません', 422);
  return order;
}

// まだピッキングしていない分について、取り出す棚の案を作る
export async function getPickingList(id: string, warehouseId: string): Promise<PickingList> {
  const order = await getOrder(id, warehouseId);
  if (!['pending', 'picking'].includes(order.status)) {
    throw new BusinessError('ピッキングが完了しているため、ピッキングリストはありません', 422);
  }

  const needs = await sql<{ itemId: string; itemCode: string; itemName: string; unit: string; quantity: number }[]>`
    SELECT i.id AS "itemId", i.code AS "itemCode", i.name AS "itemName", i.unit,
           SUM(sol.ordered_qty - sol.picked_qty)::int AS quantity
    FROM shipping_order_lines sol JOIN items i ON i.id = sol.item_id
    WHERE sol.shipping_order_id = ${id} AND sol.picked_qty < sol.ordered_qty
    GROUP BY i.id
    ORDER BY i.code
  `;
  // ピッキング入力（SC-032）の候補と同じ順。期限切れは除く
  const stocks = await sql<PickingStock[]>`
    SELECT inv.item_id AS "itemId", l.code AS "locationCode", inv.lot_number AS "lotNumber",
           to_char(inv.expiry_date, 'YYYY-MM-DD') AS "expiryDate",
           inv.quantity - inv.reserved_qty AS "availableQty"
    FROM inventory inv JOIN locations l ON l.id = inv.location_id
    WHERE inv.warehouse_id = ${warehouseId}
      AND inv.item_id = ANY(${needs.map((n) => n.itemId)})
      AND inv.quantity > inv.reserved_qty
      AND (inv.expiry_date IS NULL OR inv.expiry_date >= ${getTokyoDate()}::date)
    ORDER BY inv.expiry_date ASC NULLS LAST, inv.received_at ASC, l.code ASC
  `;
  const items = new Map(needs.map((n) => [n.itemId, n]));
  const rows = suggestPicks([...needs], [...stocks]).map(({ itemId, ...pick }) => {
    const { itemCode, itemName, unit } = items.get(itemId)!;
    return { itemCode, itemName, unit, ...pick };
  });
  return { ...order, rows };
}

export async function getDeliveryNote(id: string, warehouseId: string): Promise<DeliveryNote> {
  const order = await getOrder(id, warehouseId);
  if (!['packed', 'shipped'].includes(order.status)) {
    throw new BusinessError('ピッキングが完了すると、納品書を印刷できます', 422);
  }

  const [sender] = await sql<DeliveryNote['sender'][]>`
    SELECT t.name AS company, w.name AS warehouse, w.address, w.tel
    FROM warehouses w JOIN tenants t ON t.id = w.tenant_id
    WHERE w.id = ${warehouseId}
  `;
  // 複数の在庫から取ると明細には最後のロットしか残らないため、在庫履歴から内訳を作る。
  // 履歴の数がピッキング数と合わない商品は、ロットを載せずに明細の数だけを載せる
  const rows = await sql<DocumentItem[]>`
    WITH picked AS (
      SELECT item_id, SUM(picked_qty)::int AS quantity
      FROM shipping_order_lines WHERE shipping_order_id = ${id}
      GROUP BY item_id
    ), history AS (
      SELECT item_id, lot_number, expiry_date, -SUM(quantity)::int AS quantity,
             SUM(-SUM(quantity)) OVER (PARTITION BY item_id) AS total
      FROM inventory_transactions
      WHERE warehouse_id = ${warehouseId} AND transaction_type = 'ship'
        AND reference_type = 'shipping_order' AND reference_id = ${id}
      GROUP BY item_id, lot_number, expiry_date
    )
    SELECT i.code AS "itemCode", i.name AS "itemName", i.unit, h.lot_number AS "lotNumber",
           to_char(h.expiry_date, 'YYYY-MM-DD') AS "expiryDate",
           COALESCE(h.quantity, p.quantity) AS quantity
    FROM picked p
    JOIN items i ON i.id = p.item_id
    LEFT JOIN history h ON h.item_id = p.item_id AND h.total = p.quantity
    ORDER BY i.code, h.expiry_date NULLS LAST, h.lot_number NULLS FIRST
  `;
  return { ...order, deliveryDate: getTokyoDate(order.shippedAt ?? undefined), sender, rows: [...rows] };
}
