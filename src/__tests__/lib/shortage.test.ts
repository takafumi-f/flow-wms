import { formatShortage, getShortages } from '@/lib/utils/shortage';

const line = (itemId: string, orderedQty: number) => ({ itemId, orderedQty });
const stock = (stockQty: number, plannedQty = 0) => ({ itemId: 'a', stockQty, plannedQty });

describe('getShortages', () => {
  it('[U-SHT-01] 必要な数が出荷できる数を超えたら、不足とする', () => {
    expect(getShortages([line('a', 7)], [stock(10, 3)])).toEqual([]);
    expect(getShortages([line('a', 8)], [stock(10, 3)]))
      .toEqual([{ itemId: 'a', neededQty: 8, availableQty: 7, stockQty: 10, plannedQty: 3 }]);
  });

  it('[U-SHT-02] 同じ商品の行が複数あれば、合計して比べる', () => {
    expect(getShortages([line('a', 6), line('b', 100), line('a', 5)], [stock(10)]))
      .toMatchObject([{ itemId: 'a', neededQty: 11 }]);
  });

  it('[U-SHT-03] ほかの出荷指示の予定が在庫を超えていたら、出荷できる数は0とする', () => {
    expect(getShortages([line('a', 1)], [stock(10, 12)])).toMatchObject([{ availableQty: 0 }]);
  });

  it('[U-SHT-04] 商品を選んでいない行と、在庫がわからない商品は判定しない', () => {
    expect(getShortages([line('', 5), line('b', 5)], [stock(0)])).toEqual([]);
  });
});

it('[U-SHT-05] 不足の内容を、数の内訳とともに文章にする', () => {
  const [shortage] = getShortages([line('a', 1200)], [stock(1000, 300)]);
  expect(formatShortage(shortage)).toBe('必要1,200、出荷できる数700（在庫1,000、ほかの出荷指示の予定300）');
});
