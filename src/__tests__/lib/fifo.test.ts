import {
  allocateFIFO,
  allocateFEFO,
  getAvailableQty,
  getTotalAvailableQty,
  type InventoryLot,
} from '@/lib/utils/fifo';

const makeDate = (daysAgo: number): Date => {
  const d = new Date('2026-01-01T00:00:00Z');
  d.setDate(d.getDate() - daysAgo);
  return d;
};

const makeLot = (override: Partial<InventoryLot> & { id: string }): InventoryLot => ({
  locationId: 'loc-1',
  quantity: 100,
  reservedQty: 0,
  lotNumber: null,
  expiryDate: null,
  receivedAt: makeDate(0),
  version: 1,
  ...override,
});

describe('getAvailableQty', () => {
  it('[U-FIF-01] 有効在庫は、在庫数から引当数を引いた数', () => {
    const lot = makeLot({ id: 'a', quantity: 100, reservedQty: 30 });
    expect(getAvailableQty(lot)).toBe(70);
  });

  it('[U-FIF-02] 引当数が在庫数を超えても、有効在庫は負にしない', () => {
    const lot = makeLot({ id: 'a', quantity: 10, reservedQty: 20 });
    expect(getAvailableQty(lot)).toBe(0);
  });

  it('[U-FIF-03] 引当がなければ、全数が有効在庫', () => {
    const lot = makeLot({ id: 'a', quantity: 50, reservedQty: 0 });
    expect(getAvailableQty(lot)).toBe(50);
  });
});

describe('getTotalAvailableQty', () => {
  it('[U-FIF-04] 複数の在庫の有効在庫を合計する', () => {
    const lots = [
      makeLot({ id: 'a', quantity: 100, reservedQty: 20 }),
      makeLot({ id: 'b', quantity: 50, reservedQty: 10 }),
      makeLot({ id: 'c', quantity: 30, reservedQty: 0 }),
    ];
    expect(getTotalAvailableQty(lots)).toBe(80 + 40 + 30);
  });

  it('[U-FIF-05] 在庫がなければ合計は0', () => {
    expect(getTotalAvailableQty([])).toBe(0);
  });

  it('[U-FIF-06] 全数が引当済みの在庫は合計に含めない', () => {
    const lots = [
      makeLot({ id: 'a', quantity: 50, reservedQty: 50 }),
      makeLot({ id: 'b', quantity: 20, reservedQty: 0 }),
    ];
    expect(getTotalAvailableQty(lots)).toBe(20);
  });
});

describe('allocateFIFO', () => {
  const lots: InventoryLot[] = [
    makeLot({ id: 'new', quantity: 100, receivedAt: makeDate(1) }),  // 1日前
    makeLot({ id: 'old', quantity: 100, receivedAt: makeDate(10) }), // 10日前（古い）
    makeLot({ id: 'mid', quantity: 100, receivedAt: makeDate(5) }),  // 5日前
  ];

  it('[U-FIF-07] 入荷の古い在庫から引き当てる', () => {
    const result = allocateFIFO(lots, 50);
    expect(result.success).toBe(true);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0].inventoryId).toBe('old');
    expect(result.allocations[0].quantity).toBe(50);
  });

  it('[U-FIF-08] 1つの在庫で足りなければ、次に古い在庫も使う', () => {
    const smallLots: InventoryLot[] = [
      makeLot({ id: 'old', quantity: 30, receivedAt: makeDate(10) }),
      makeLot({ id: 'mid', quantity: 30, receivedAt: makeDate(5) }),
      makeLot({ id: 'new', quantity: 30, receivedAt: makeDate(1) }),
    ];
    const result = allocateFIFO(smallLots, 70);
    expect(result.success).toBe(true);
    expect(result.allocations).toHaveLength(3);
    expect(result.shortfall).toBe(0);
    // 古い順に割り当て
    expect(result.allocations[0].inventoryId).toBe('old');
    expect(result.allocations[1].inventoryId).toBe('mid');
  });

  it('[U-FIF-09] 足りない場合は、不足数を返す', () => {
    const result = allocateFIFO(lots, 400);
    expect(result.success).toBe(false);
    expect(result.shortfall).toBe(100);
    expect(result.allocations.reduce((s, a) => s + a.quantity, 0)).toBe(300);
  });

  it('[U-FIF-10] 全数が引当済みの在庫は使わない', () => {
    const reservedLots: InventoryLot[] = [
      makeLot({ id: 'old', quantity: 50, reservedQty: 50, receivedAt: makeDate(10) }),
      makeLot({ id: 'new', quantity: 50, reservedQty: 0, receivedAt: makeDate(1) }),
    ];
    const result = allocateFIFO(reservedLots, 30);
    expect(result.success).toBe(true);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0].inventoryId).toBe('new');
  });

  it('[U-FIF-11] 必要数が0なら何も引き当てない', () => {
    const result = allocateFIFO(lots, 0);
    expect(result.success).toBe(true);
    expect(result.allocations).toHaveLength(0);
    expect(result.shortfall).toBe(0);
  });

  it('[U-FIF-12] 引き当て結果にロット番号を含める', () => {
    const lotsWithLot: InventoryLot[] = [
      makeLot({ id: 'a', lotNumber: 'LOT-001', receivedAt: makeDate(5) }),
    ];
    const result = allocateFIFO(lotsWithLot, 10);
    expect(result.allocations[0].lotNumber).toBe('LOT-001');
  });
});

describe('allocateFEFO', () => {
  const makeExpiry = (daysFromNow: number): Date => {
    const d = new Date('2026-06-01T00:00:00Z');
    d.setDate(d.getDate() + daysFromNow);
    return d;
  };

  const lots: InventoryLot[] = [
    makeLot({ id: 'far', quantity: 100, expiryDate: makeExpiry(90) }),
    makeLot({ id: 'near', quantity: 100, expiryDate: makeExpiry(10) }),
    makeLot({ id: 'mid', quantity: 100, expiryDate: makeExpiry(30) }),
    makeLot({ id: 'no-expiry', quantity: 100, expiryDate: null }),
  ];

  it('[U-FIF-13] 期限の近い在庫から引き当てる', () => {
    const result = allocateFEFO(lots, 50);
    expect(result.success).toBe(true);
    expect(result.allocations[0].inventoryId).toBe('near');
  });

  it('[U-FIF-14] 期限のない在庫は最後に使う', () => {
    const result = allocateFEFO(lots, 350);
    expect(result.success).toBe(true);
    const lastAlloc = result.allocations[result.allocations.length - 1];
    expect(lastAlloc.inventoryId).toBe('no-expiry');
  });

  it('[U-FIF-15] 期限の近い順に並べる', () => {
    const result = allocateFEFO(lots, 200);
    expect(result.allocations[0].inventoryId).toBe('near');
    expect(result.allocations[1].inventoryId).toBe('mid');
  });

  it('[U-FIF-16] すべて期限がなくても引き当てられる', () => {
    const noExpiryLots: InventoryLot[] = [
      makeLot({ id: 'a', quantity: 50, expiryDate: null, receivedAt: makeDate(10) }),
      makeLot({ id: 'b', quantity: 50, expiryDate: null, receivedAt: makeDate(5) }),
    ];
    const result = allocateFEFO(noExpiryLots, 60);
    expect(result.success).toBe(true);
  });
});
