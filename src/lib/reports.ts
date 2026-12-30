import sql from '@/lib/db';
import { getTokyoDate } from '@/lib/utils/date';
import {
  buildInventoryReport,
  type DailyOrder, type DailyReport, type DailySection, type DailyWork,
  type InventoryReport, type InventoryStock, type OperationsReport, type WorkerResult,
} from '@/lib/utils/reports';

export interface ReportOwner {
  company: string;
  warehouse: string;
}

// レポートに載せる会社名と倉庫名
export async function getReportOwner(warehouseId: string): Promise<ReportOwner> {
  const [owner] = await sql<ReportOwner[]>`
    SELECT t.name AS company, w.name AS warehouse
    FROM warehouses w JOIN tenants t ON t.id = w.tenant_id
    WHERE w.id = ${warehouseId}
  `;
  return owner;
}

// 日本時間でのその日の始まり
const startOf = (date: string) => sql`(${date}::date::timestamp AT TIME ZONE 'Asia/Tokyo')`;
const endOf = (date: string) => sql`((${date}::date + 1)::timestamp AT TIME ZONE 'Asia/Tokyo')`;

type DailyRow = DailyOrder & { totalItemCount: number };

export async function getDailyReport(warehouseId: string, date: string): Promise<DailyReport> {
  const [receiving, shipping] = await Promise.all([
    sql<DailyRow[]>`
      WITH lines AS (
        SELECT ro.id, ro.order_number, p.name AS partner_name, ro.received_at, rol.item_id, rol.received_qty AS qty
        FROM receiving_orders ro
        JOIN receiving_order_lines rol ON rol.receiving_order_id = ro.id
        LEFT JOIN partners p ON p.id = ro.supplier_id
        WHERE ro.warehouse_id = ${warehouseId} AND ro.status = 'completed'
          AND ro.received_at >= ${startOf(date)} AND ro.received_at < ${endOf(date)}
      )
      SELECT order_number AS "orderNumber", partner_name AS "partnerName",
             COUNT(DISTINCT item_id)::int AS "itemCount", SUM(qty)::int AS quantity,
             (SELECT COUNT(DISTINCT item_id) FROM lines)::int AS "totalItemCount"
      FROM lines
      GROUP BY id, order_number, partner_name, received_at
      ORDER BY received_at, order_number
    `,
    sql<DailyRow[]>`
      WITH lines AS (
        SELECT so.id, so.order_number, COALESCE(NULLIF(so.ship_to_name, ''), p.name) AS partner_name,
               so.shipped_at, sol.item_id, sol.picked_qty AS qty
        FROM shipping_orders so
        JOIN shipping_order_lines sol ON sol.shipping_order_id = so.id
        LEFT JOIN partners p ON p.id = so.customer_id
        WHERE so.warehouse_id = ${warehouseId} AND so.status = 'shipped'
          AND so.shipped_at >= ${startOf(date)} AND so.shipped_at < ${endOf(date)}
      )
      SELECT order_number AS "orderNumber", partner_name AS "partnerName",
             COUNT(DISTINCT item_id)::int AS "itemCount", SUM(qty)::int AS quantity,
             (SELECT COUNT(DISTINCT item_id) FROM lines)::int AS "totalItemCount"
      FROM lines
      GROUP BY id, order_number, partner_name, shipped_at
      ORDER BY shipped_at, order_number
    `,
  ]);
  return { date, receiving: toSection(receiving), shipping: toSection(shipping) };
}

function toSection(rows: DailyRow[]): DailySection {
  return {
    itemCount: rows[0]?.totalItemCount ?? 0,
    quantity: rows.reduce((sum, r) => sum + r.quantity, 0),
    orders: rows.map(({ orderNumber, partnerName, itemCount, quantity }) => (
      { orderNumber, partnerName, itemCount, quantity }
    )),
  };
}

// その日の終わりの在庫数 = 今の在庫数 − 翌日以降の増減
export async function getInventoryReport(warehouseId: string, date: string): Promise<InventoryReport> {
  const isToday = date === getTokyoDate();
  const stocks = await sql<InventoryStock[]>`
    WITH stock AS (
      SELECT item_id, SUM(quantity) AS qty, SUM(quantity - reserved_qty) AS available,
             MIN(expiry_date) FILTER (WHERE quantity > 0) AS expiry_date
      FROM inventory WHERE warehouse_id = ${warehouseId}
      GROUP BY item_id
    ), changes AS (
      SELECT item_id, SUM(quantity) AS qty
      FROM inventory_transactions
      WHERE warehouse_id = ${warehouseId} AND created_at >= ${endOf(date)}
      GROUP BY item_id
    ), items_at_date AS (
      SELECT i.*, (COALESCE(s.qty, 0) - COALESCE(c.qty, 0))::int AS qty,
             COALESCE(s.available, 0)::int AS available, s.expiry_date
      FROM items i
      JOIN warehouses w ON w.tenant_id = i.tenant_id AND w.id = ${warehouseId}
      LEFT JOIN stock s ON s.item_id = i.id
      LEFT JOIN changes c ON c.item_id = i.id
    )
    SELECT code, name, unit, qty AS quantity, COALESCE(unit_price, 0) AS "unitPrice",
           reorder_point AS "reorderPoint",
           CASE WHEN ${isToday} THEN available END AS "availableQty",
           CASE WHEN ${isToday} THEN expiry_date - ${date}::date END AS "daysToExpiry"
    FROM items_at_date
    WHERE qty <> 0 OR (is_active AND reorder_point IS NOT NULL)
    ORDER BY code
  `;
  return buildInventoryReport(date, isToday, stocks);
}

export async function getOperationsReport(
  warehouseId: string,
  { dateFrom, dateTo, userId }: { dateFrom: string; dateTo: string; userId?: string },
): Promise<OperationsReport> {
  // 検品またはピッキングを1回登録するごとに、在庫履歴が1件残る
  const works = sql`
    SELECT user_id, transaction_type AS type, ABS(quantity) AS qty,
           created_at AT TIME ZONE 'Asia/Tokyo' AS at
    FROM inventory_transactions
    WHERE warehouse_id = ${warehouseId} AND transaction_type IN ('receive', 'ship')
      AND created_at >= ${startOf(dateFrom)} AND created_at < ${endOf(dateTo)}
      ${userId ? sql`AND user_id = ${userId}` : sql``}
  `;
  const [workers, days] = await Promise.all([
    sql<WorkerResult[]>`
      SELECT COALESCE(u.name, '不明') AS name,
             COUNT(*) FILTER (WHERE type = 'receive')::int AS "receivingCount",
             COALESCE(SUM(qty) FILTER (WHERE type = 'receive'), 0)::int AS "receivingQty",
             COUNT(*) FILTER (WHERE type = 'ship')::int AS "pickingCount",
             COALESCE(SUM(qty) FILTER (WHERE type = 'ship'), 0)::int AS "pickingQty",
             ROUND(COUNT(*) FILTER (WHERE type = 'ship')::numeric / NULLIF(
               COUNT(DISTINCT date_trunc('hour', at)) FILTER (WHERE type = 'ship'), 0
             ), 1)::float8 AS "picksPerHour",
             COUNT(DISTINCT at::date)::int AS "workingDays"
      FROM (${works}) works
      LEFT JOIN users u ON u.id = works.user_id
      GROUP BY works.user_id, u.name
      ORDER BY u.name, works.user_id
    `,
    sql<DailyWork[]>`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
             COUNT(works.type) FILTER (WHERE type = 'receive')::int AS "receivingCount",
             COUNT(works.type) FILTER (WHERE type = 'ship')::int AS "pickingCount"
      FROM generate_series(${dateFrom}::date, ${dateTo}::date, INTERVAL '1 day') AS d(day)
      LEFT JOIN (${works}) works ON works.at::date = d.day
      GROUP BY d.day
      ORDER BY d.day
    `,
  ]);
  return { dateFrom, dateTo, workers: [...workers], days: [...days] };
}
