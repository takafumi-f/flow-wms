import { orderPendingLines, selectByLocation } from '@/lib/utils/handy-picking';
import type { PickingCandidate } from '@/types';

function candidate(id: string, locationCode: string, isExpired = false): PickingCandidate {
  return {
    inventoryId: id, locationCode, isExpired,
    lotNumber: null, serialNumber: null, expiryDate: null,
    receivedDate: '2026-01-01', availableQty: 5,
  };
}

describe('orderPendingLines', () => {
  const lines = ['a', 'b', 'c'].map((id) => ({ id, orderedQty: 5, pickedQty: 0 }));
  const ids = (skipped: string[], target = lines) =>
    orderPendingLines(target, skipped).map((l) => l.id);

  it('[U-HND-01] スキップした明細を、スキップした順に後ろへ回す', () => {
    expect(ids([])).toEqual(['a', 'b', 'c']);
    expect(ids(['a'])).toEqual(['b', 'c', 'a']);
    expect(ids(['b', 'a'])).toEqual(['c', 'b', 'a']);
  });

  it('[U-HND-02] 完了した明細は含めない', () => {
    const done = lines.map((l) => (l.id === 'a' ? { ...l, pickedQty: 5 } : l));
    expect(ids(['a'], done)).toEqual(['b', 'c']);
  });
});

describe('selectByLocation', () => {
  const candidates = [
    candidate('1', 'A-01'), candidate('2', 'A-01'), candidate('3', 'B-01'),
    candidate('4', 'A-01', true), candidate('5', 'C-01', true),
  ];

  it('[U-HND-03] 案内した棚なら、先頭の在庫を選ぶ', () => {
    expect(selectByLocation(candidates, 'A-01')).toEqual({
      ok: true, candidate: candidates[0], isSuggested: true,
    });
  });

  it('[U-HND-04] 案内と違う棚でも、在庫があれば選べる', () => {
    expect(selectByLocation(candidates, 'B-01')).toEqual({
      ok: true, candidate: candidates[2], isSuggested: false,
    });
  });

  it('[U-HND-05] 在庫がない棚と、期限切れの在庫しかない棚を区別する', () => {
    expect(selectByLocation(candidates, 'Z-01')).toEqual({ ok: false, reason: 'NO_STOCK' });
    expect(selectByLocation(candidates, 'C-01')).toEqual({ ok: false, reason: 'EXPIRED' });
  });

  it('[U-HND-06] 期限切れの在庫が先頭にあっても、案内の対象にしない', () => {
    const list = [candidate('x', 'A-01', true), candidate('y', 'B-01')];
    expect(selectByLocation(list, 'B-01')).toMatchObject({ ok: true, isSuggested: true });
  });
});
