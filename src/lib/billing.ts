import sql from '@/lib/db';
import type { BillingPeriod, BillingUsage } from '@/lib/utils/billing';

// 対象期間の保管・入庫・出荷の数量を集計する。日付の区切りは日本時間
export async function getBillingUsage(
  warehouseId: string,
  period: BillingPeriod,
): Promise<BillingUsage> {
  const { firstDate, lastDate } = period;

  const [row] = await sql<BillingUsage[]>`
    WITH days AS (
      SELECT generate_series(${firstDate}::date, ${lastDate}::date, INTERVAL '1 day')::date AS day
    ),
    current_stock AS (
      SELECT location_id, SUM(quantity) AS qty
      FROM inventory WHERE warehouse_id = ${warehouseId}
      GROUP BY location_id
    ),
    -- 対象期間の初日以降の増減を、棚と日ごとにまとめる
    changes AS (
      SELECT location_id, (created_at AT TIME ZONE 'Asia/Tokyo')::date AS day, SUM(quantity) AS qty
      FROM inventory_transactions
      WHERE warehouse_id = ${warehouseId}
        AND created_at >= (${firstDate}::date::timestamp AT TIME ZONE 'Asia/Tokyo')
      GROUP BY 1, 2
    ),
    target_locations AS (
      SELECT location_id FROM current_stock
      UNION
      SELECT location_id FROM changes
    ),
    -- その日の終わりの在庫数 = 現在の在庫数 − 翌日以降の増減
    daily_stock AS (
      SELECT d.day, t.location_id,
             COALESCE(MAX(s.qty), 0) - COALESCE(SUM(c.qty), 0) AS qty
      FROM days d
      CROSS JOIN target_locations t
      LEFT JOIN current_stock s ON s.location_id = t.location_id
      LEFT JOIN changes c ON c.location_id = t.location_id AND c.day > d.day
      GROUP BY d.day, t.location_id
    )
    SELECT
      (SELECT COUNT(*) FROM daily_stock WHERE qty > 0)::int AS "storageLocationDays",
      (SELECT COUNT(*)
       FROM receiving_order_lines rol
       JOIN receiving_orders ro ON ro.id = rol.receiving_order_id
       WHERE ro.warehouse_id = ${warehouseId} AND ro.status = 'completed'
         AND (ro.received_at AT TIME ZONE 'Asia/Tokyo')::date
             BETWEEN ${firstDate}::date AND ${lastDate}::date)::int AS "inboundLines",
      (SELECT COUNT(*)
       FROM shipping_order_lines sol
       JOIN shipping_orders so ON so.id = sol.shipping_order_id
       WHERE so.warehouse_id = ${warehouseId} AND so.status = 'shipped'
         AND (so.shipped_at AT TIME ZONE 'Asia/Tokyo')::date
             BETWEEN ${firstDate}::date AND ${lastDate}::date)::int AS "outboundLines"
  `;
  return row;
}
