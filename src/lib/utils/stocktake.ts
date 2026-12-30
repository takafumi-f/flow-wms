// 棚卸ユーティリティ

export const RECOUNT_THRESHOLD_PCT = 5;

// 帳簿数との差が大きく、数え直しを促すべきか
export function needsRecount(systemQty: number, countedQty: number): boolean {
  const diff = Math.abs(countedQty - systemQty);
  if (diff === 0) return false;
  if (systemQty === 0) return true;
  return (diff / systemQty) * 100 > RECOUNT_THRESHOLD_PCT;
}

export interface StockRow {
  id: string;
  quantity: number;
  reservedQty: number;
}

export interface StockChange {
  id: string;
  before: number;
  after: number;
}

// 差異を在庫の行に割り振る。rows は期限の近い順、入荷の古い順に並んでいること。
// 不足は先頭の行から減らし、過剰は末尾の行に加える。引当分は減らせないため、減らしきれない場合は null を返す
export function allocateDifference(rows: StockRow[], difference: number): StockChange[] | null {
  if (difference === 0) return [];

  if (difference > 0) {
    const last = rows[rows.length - 1];
    return last ? [{ id: last.id, before: last.quantity, after: last.quantity + difference }] : null;
  }

  const changes: StockChange[] = [];
  let shortage = -difference;
  for (const row of rows) {
    const reducible = Math.min(shortage, Math.max(0, row.quantity - row.reservedQty));
    if (reducible === 0) continue;
    changes.push({ id: row.id, before: row.quantity, after: row.quantity - reducible });
    shortage -= reducible;
    if (shortage === 0) return changes;
  }
  return null;
}
