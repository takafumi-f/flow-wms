import type { PickingCandidate } from '@/types';

// 次にピッキングする明細の順番。スキップした明細は、スキップした順に後ろへ回す
export function orderPendingLines<T extends { id: string; orderedQty: number; pickedQty: number }>(
  lines: T[],
  skippedIds: string[],
): T[] {
  const pending = lines.filter((l) => l.pickedQty < l.orderedQty);
  return [
    ...pending.filter((l) => !skippedIds.includes(l.id)),
    ...skippedIds.flatMap((id) => pending.filter((l) => l.id === id)),
  ];
}

export type LocationScanResult =
  | { ok: true; candidate: PickingCandidate; isSuggested: boolean }
  | { ok: false; reason: 'NO_STOCK' | 'EXPIRED' };

// スキャンした棚にある在庫を選ぶ。candidates は取り出す順（期限の近い順、入荷の古い順）に並んでいること
export function selectByLocation(
  candidates: PickingCandidate[],
  locationCode: string,
): LocationScanResult {
  const inLocation = candidates.filter((c) => c.locationCode === locationCode);
  if (inLocation.length === 0) return { ok: false, reason: 'NO_STOCK' };

  const candidate = inLocation.find((c) => !c.isExpired);
  if (!candidate) return { ok: false, reason: 'EXPIRED' };

  return {
    ok: true,
    candidate,
    isSuggested: candidate === candidates.find((c) => !c.isExpired),
  };
}
