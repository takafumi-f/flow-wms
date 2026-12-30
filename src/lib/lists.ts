import sql from '@/lib/db';
import { getPaging, type Paging, type ShippingSort } from '@/lib/utils/list';
import type { Row } from 'postgres';

const ORDER_PAGE_SIZE = 50;
const INVENTORY_PAGE_SIZE = 100;

interface ListPage {
  rows: Row[];
  total: number;
  paging: Paging;
}

// 倉庫の出荷指示を、指定した並び順で1ページ分返す
export async function listShippingOrders(
  warehouseId: string,
  { sort, order }: ShippingSort,
  page: number,
): Promise<ListPage> {
  const [{ total }] = await sql<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM shipping_orders WHERE warehouse_id = ${warehouseId}
  `;
  const paging = getPaging(page, total, ORDER_PAGE_SIZE);
  const direction = order === 'asc' ? sql`ASC` : sql`DESC`;
  // 出荷期日のないものは、どちらの順でも末尾に置く
  const orderBy = sort === 'priority'
    ? sql`so.priority ${direction}, so.required_date ASC NULLS LAST`
    : sql`so.required_date ${direction} NULLS LAST, so.priority DESC`;

  // ページをまたいで抜けや重複が出ないように、最後はIDで順番を決める
  const rows = await sql`
    SELECT so.*, p.name AS customer_name
    FROM shipping_orders so
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.warehouse_id = ${warehouseId}
    ORDER BY ${orderBy}, so.created_at DESC, so.id
    LIMIT ${ORDER_PAGE_SIZE} OFFSET ${paging.offset}
  `;
  return { rows: [...rows], total, paging };
}

// 倉庫の入荷予定を、登録の新しい順に1ページ分返す
export async function listReceivingOrders(warehouseId: string, page: number): Promise<ListPage> {
  const [{ total }] = await sql<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM receiving_orders WHERE warehouse_id = ${warehouseId}
  `;
  const paging = getPaging(page, total, ORDER_PAGE_SIZE);
  const rows = await sql`
    SELECT ro.*, p.name AS supplier_name
    FROM receiving_orders ro
    LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.warehouse_id = ${warehouseId}
    ORDER BY ro.created_at DESC, ro.id
    LIMIT ${ORDER_PAGE_SIZE} OFFSET ${paging.offset}
  `;
  return { rows: [...rows], total, paging };
}

// 倉庫の在庫を商品ごとに合計し、商品コード順に1ページ分返す
export async function listInventorySummary(warehouseId: string, page: number): Promise<ListPage> {
  const [{ total }] = await sql<{ total: number }[]>`
    SELECT COUNT(DISTINCT item_id)::int AS total FROM inventory WHERE warehouse_id = ${warehouseId}
  `;
  const paging = getPaging(page, total, INVENTORY_PAGE_SIZE);
  const rows = await sql`
    SELECT
      i.id AS item_id,
      i.code AS item_code,
      i.name AS item_name,
      i.unit,
      i.reorder_point,
      SUM(inv.quantity) AS total_qty,
      SUM(inv.reserved_qty) AS reserved_qty,
      SUM(inv.quantity - inv.reserved_qty) AS available_qty,
      COUNT(DISTINCT inv.location_id) AS location_count
    FROM inventory inv
    JOIN items i ON i.id = inv.item_id
    WHERE inv.warehouse_id = ${warehouseId}
    GROUP BY i.id
    ORDER BY i.code, i.id
    LIMIT ${INVENTORY_PAGE_SIZE} OFFSET ${paging.offset}
  `;
  return { rows: [...rows], total, paging };
}
