import sql from '@/lib/db';
import { isUuid } from '@/lib/utils/uuid';

export interface StocktakeSummary {
  id: string;
  name: string;
  status: string;
  targetDate: string;
  total: number;
  counted: number;
  differences: number;
}

export interface StocktakeLine {
  id: string;
  locationCode: string;
  itemCode: string;
  itemName: string;
  unit: string;
  lotNumber: string | null;
  systemQty: number;
  countedQty: number | null;
}

export interface Stocktake {
  id: string;
  name: string;
  status: string;
  targetDate: string;
  lines: StocktakeLine[];
}

export async function getStocktakes(
  warehouseId: string,
  { isOpenOnly = false } = {},
): Promise<StocktakeSummary[]> {
  return sql<StocktakeSummary[]>`
    SELECT st.id, st.name, st.status, to_char(st.target_date, 'YYYY-MM-DD') AS "targetDate",
           COUNT(sl.id)::int AS total,
           COUNT(sl.counted_qty)::int AS counted,
           COUNT(*) FILTER (WHERE sl.counted_qty <> sl.system_qty)::int AS differences
    FROM stocktakes st
    LEFT JOIN stocktake_lines sl ON sl.stocktake_id = st.id
    WHERE st.warehouse_id = ${warehouseId}
      ${isOpenOnly ? sql`AND st.status = 'in_progress'` : sql``}
    GROUP BY st.id
    ORDER BY st.created_at DESC
    LIMIT 50
  `;
}

export async function getStocktake(id: string, warehouseId: string): Promise<Stocktake | null> {
  if (!isUuid(id)) return null;

  const [stocktake] = await sql<Omit<Stocktake, 'lines'>[]>`
    SELECT id, name, status, to_char(target_date, 'YYYY-MM-DD') AS "targetDate"
    FROM stocktakes
    WHERE id = ${id} AND warehouse_id = ${warehouseId}
  `;
  if (!stocktake) return null;

  const lines = await sql<StocktakeLine[]>`
    SELECT sl.id, l.code AS "locationCode", i.code AS "itemCode", i.name AS "itemName", i.unit,
           sl.lot_number AS "lotNumber", sl.system_qty AS "systemQty", sl.counted_qty AS "countedQty"
    FROM stocktake_lines sl
    JOIN locations l ON l.id = sl.location_id
    JOIN items i ON i.id = sl.item_id
    WHERE sl.stocktake_id = ${id}
    ORDER BY l.code, i.code, sl.lot_number NULLS FIRST, sl.id
  `;
  return { ...stocktake, lines: [...lines] };
}
