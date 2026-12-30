import { suggestPicks, type PickingStock } from '@/lib/utils/picking-list';

const stock = (itemId: string, locationCode: string, availableQty: number, lotNumber: string | null = null): PickingStock => (
  { itemId, locationCode, availableQty, lotNumber, expiryDate: null }
);
const summary = (...args: Parameters<typeof suggestPicks>) => (
  suggestPicks(...args).map((p) => [p.itemId, p.locationCode, p.quantity])
);

describe('suggestPicks', () => {
  it('[U-PKL-01] 必要な数になるまで、渡された順に在庫を選ぶ', () => {
    expect(summary([{ itemId: 'a', quantity: 7 }], [stock('a', 'C-1', 5), stock('a', 'A-1', 5), stock('a', 'B-1', 5)]))
      .toEqual([['a', 'A-1', 2], ['a', 'C-1', 5]]);
  });

  it('[U-PKL-02] 結果を、棚を回る順に並べる', () => {
    expect(summary(
      [{ itemId: 'a', quantity: 1 }, { itemId: 'b', quantity: 1 }],
      [stock('a', 'B-1', 1), stock('b', 'A-1', 1)],
    )).toEqual([['b', 'A-1', 1], ['a', 'B-1', 1]]);
  });

  it('[U-PKL-03] 在庫が足りない分は、棚なしで末尾に置く', () => {
    expect(summary([{ itemId: 'a', quantity: 5 }, { itemId: 'b', quantity: 2 }], [stock('a', 'A-1', 3), stock('b', 'Z-1', 2)]))
      .toEqual([['a', 'A-1', 3], ['b', 'Z-1', 2], ['a', null, 2]]);
  });

  it('[U-PKL-04] 同じ商品の明細が複数あっても、同じ在庫を二重に選ばない', () => {
    expect(summary([{ itemId: 'a', quantity: 3 }, { itemId: 'a', quantity: 3 }], [stock('a', 'A-1', 4)]))
      .toEqual([['a', 'A-1', 4], ['a', null, 2]]);
  });
});
