// 出荷検品ユーティリティ

export interface InspectionLine {
  id: string;
  itemCode: string;
  barcode: string | null;
  orderedQty: number;
}

// 明細IDごとの検品済み数
export type InspectedQtyMap = Record<string, number>;

export type ScanResult =
  | { ok: true; lineId: string; inspected: InspectedQtyMap }
  | { ok: false; reason: 'NOT_IN_ORDER' | 'QTY_EXCEEDED' };

// スキャン1回を1点として数える。バーコード未登録の商品は商品コードでも照合できる
export function applyScan(
  lines: InspectionLine[],
  inspected: InspectedQtyMap,
  code: string,
): ScanResult {
  const matched = lines.filter((l) => l.barcode === code || l.itemCode === code);
  if (matched.length === 0) return { ok: false, reason: 'NOT_IN_ORDER' };

  // 同じ商品が複数の明細にある場合は、未完了の明細から順に数える
  const target = matched.find((l) => (inspected[l.id] ?? 0) < l.orderedQty);
  if (!target) return { ok: false, reason: 'QTY_EXCEEDED' };

  return {
    ok: true,
    lineId: target.id,
    inspected: { ...inspected, [target.id]: (inspected[target.id] ?? 0) + 1 },
  };
}

export function isInspectionComplete(
  lines: Pick<InspectionLine, 'id' | 'orderedQty'>[],
  inspected: InspectedQtyMap,
): boolean {
  return lines.length > 0 && lines.every((l) => inspected[l.id] === l.orderedQty);
}

export type ShipBlockReason = 'ORDER_CLOSED' | 'PICKING_INCOMPLETE' | 'INSPECTION_INCOMPLETE';

// 出荷確定できない理由を返す。確定できる場合は null
export function getShipBlockReason(
  status: string,
  lines: { id: string; orderedQty: number; pickedQty: number }[],
  inspected: InspectedQtyMap,
): ShipBlockReason | null {
  if (status === 'shipped' || status === 'cancelled') return 'ORDER_CLOSED';
  if (status !== 'packed' || lines.some((l) => l.pickedQty < l.orderedQty)) {
    return 'PICKING_INCOMPLETE';
  }
  if (!isInspectionComplete(lines, inspected)) return 'INSPECTION_INCOMPLETE';
  return null;
}
