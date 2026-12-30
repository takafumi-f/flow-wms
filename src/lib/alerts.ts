import sql from '@/lib/db';
import {
  detectExpiryAlert,
  detectStockDiscrepancy,
  detectWorkerEfficiencyDrop,
  sortBySeverity,
  type Alert,
} from '@/lib/utils/alert';
import { getTokyoDate } from '@/lib/utils/date';

export interface AlertItem extends Pick<Alert, 'type' | 'severity' | 'message'> {
  target: string; // 商品コード、または作業者名
}

function toItem(alert: Alert | null, target: string): AlertItem[] {
  if (!alert) return [];
  const { type, severity, message } = alert;
  return [{ type, severity, target, message }];
}

// 倉庫のアラートを、重要度の高い順に取得する。作業効率は、見る権限がある場合だけ含める
export async function getAlerts(
  warehouseId: string,
  { includeEfficiency }: { includeEfficiency: boolean },
): Promise<AlertItem[]> {
  const today = getTokyoDate();
  const [discrepancies, expiries, efficiencies] = await Promise.all([
    getDiscrepancyAlerts(warehouseId),
    getExpiryAlerts(warehouseId, today),
    includeEfficiency ? getEfficiencyAlerts(warehouseId, today) : [],
  ]);
  return sortBySeverity([...discrepancies, ...expiries, ...efficiencies]);
}

// 在庫差異: 過去30日に確定した棚卸
async function getDiscrepancyAlerts(warehouseId: string): Promise<AlertItem[]> {
  const rows = await sql<{ item_code: string; system_qty: number; counted_qty: number }[]>`
    SELECT i.code AS item_code, sl.system_qty, sl.counted_qty
    FROM stocktake_lines sl
    JOIN stocktakes st ON st.id = sl.stocktake_id
    JOIN items i ON i.id = sl.item_id
    WHERE st.warehouse_id = ${warehouseId}
      AND st.status = 'completed'
      AND st.completed_at >= NOW() - INTERVAL '30 days'
      AND sl.counted_qty <> sl.system_qty
    ORDER BY ABS(sl.difference) DESC
    LIMIT 50
  `;
  return rows.flatMap((r) => toItem(detectStockDiscrepancy(r.system_qty, r.counted_qty), r.item_code));
}

// 期限: 賞味期限まで30日以内の在庫
async function getExpiryAlerts(warehouseId: string, today: string): Promise<AlertItem[]> {
  const rows = await sql<
    { item_code: string; item_name: string; lot_number: string | null; days: number }[]
  >`
    SELECT i.code AS item_code, i.name AS item_name, inv.lot_number,
           inv.expiry_date - ${today}::date AS days
    FROM inventory inv
    JOIN items i ON i.id = inv.item_id
    WHERE inv.warehouse_id = ${warehouseId}
      AND inv.quantity > 0
      AND inv.expiry_date <= ${today}::date + 30
    GROUP BY i.code, i.name, inv.lot_number, inv.expiry_date
    ORDER BY inv.expiry_date
    LIMIT 50
  `;
  return rows.flatMap((r) => {
    const name = `${r.item_name}${r.lot_number ? ` [${r.lot_number}]` : ''}`;
    return toItem(detectExpiryAlert(name, r.days), r.item_code);
  });
}

// 作業効率: 直近7日間を、本人のその前の30日間と比べる。元データはピッキングの在庫履歴
async function getEfficiencyAlerts(warehouseId: string, today: string): Promise<AlertItem[]> {
  const rows = await sql<{
    name: string;
    current_count: number;
    current_hours: number;
    baseline_count: number;
    baseline_hours: number;
  }[]>`
    WITH picks AS (
      SELECT user_id,
             date_trunc('hour', created_at AT TIME ZONE 'Asia/Tokyo') AS hour,
             (created_at AT TIME ZONE 'Asia/Tokyo')::date > ${today}::date - 7 AS is_current
      FROM inventory_transactions
      WHERE warehouse_id = ${warehouseId}
        AND transaction_type = 'ship'
        AND created_at >= ((${today}::date - 36)::timestamp AT TIME ZONE 'Asia/Tokyo')
    )
    SELECT u.name,
           COUNT(*) FILTER (WHERE p.is_current)::int AS current_count,
           COUNT(DISTINCT p.hour) FILTER (WHERE p.is_current)::int AS current_hours,
           COUNT(*) FILTER (WHERE NOT p.is_current)::int AS baseline_count,
           COUNT(DISTINCT p.hour) FILTER (WHERE NOT p.is_current)::int AS baseline_hours
    FROM picks p
    JOIN users u ON u.id = p.user_id
    WHERE u.is_active
    GROUP BY u.id, u.name
    ORDER BY u.name
  `;
  return rows.flatMap((r) =>
    toItem(
      detectWorkerEfficiencyDrop(
        { count: r.current_count, hours: r.current_hours },
        { count: r.baseline_count, hours: r.baseline_hours },
      ),
      r.name,
    ),
  );
}
