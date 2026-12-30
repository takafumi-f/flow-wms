import {
  calcStorageFee,
  calcHandlingFee,
  calcMonthlyBilling,
  daysInMonth,
} from '@/lib/utils/billing';

describe('calcStorageFee', () => {
  it('[U-BIL-01] 保管料は、棚数×単価×日数で計算する', () => {
    expect(calcStorageFee(10, 10, 30)).toBe(3000);
  });

  it('[U-BIL-02] 棚数が0なら保管料は0円', () => {
    expect(calcStorageFee(0, 10, 30)).toBe(0);
  });

  it('[U-BIL-03] 棚数・単価・日数が負なら保管料は0円', () => {
    expect(calcStorageFee(-1, 10, 30)).toBe(0);
    expect(calcStorageFee(10, -1, 30)).toBe(0);
    expect(calcStorageFee(10, 10, -1)).toBe(0);
  });

  it('[U-BIL-04] 保管料の端数は切り上げる', () => {
    // 3 * 3.33 * 1 = 9.99 → ceil → 10
    expect(calcStorageFee(3, 3.33, 1)).toBe(10);
  });
});

describe('calcHandlingFee', () => {
  it('[U-BIL-05] 作業料は、明細数×単価で計算する', () => {
    expect(calcHandlingFee(100, 50)).toBe(5000);
  });

  it('[U-BIL-06] 明細数が0なら作業料は0円', () => {
    expect(calcHandlingFee(0, 50)).toBe(0);
  });

  it('[U-BIL-07] 明細数・単価が負なら作業料は0円', () => {
    expect(calcHandlingFee(-1, 50)).toBe(0);
    expect(calcHandlingFee(10, -1)).toBe(0);
  });

  it('[U-BIL-08] 作業料の端数は切り上げる', () => {
    expect(calcHandlingFee(1, 1.5)).toBe(2);
  });
});

describe('calcMonthlyBilling', () => {
  const base = {
    storageDays: 30,
    locationCount: 100,
    storageFeePerLocationPerDay: 10,
    inboundLines: 200,
    outboundLines: 300,
    inboundFeePerLine: 50,
    outboundFeePerLine: 80,
  };

  it('[U-BIL-09] 保管料・入庫料・出荷料と合計を計算する', () => {
    const result = calcMonthlyBilling(base);
    expect(result.storageFee).toBe(30000);   // 100 * 10 * 30
    expect(result.inboundFee).toBe(10000);   // 200 * 50
    expect(result.outboundFee).toBe(24000);  // 300 * 80
    expect(result.total).toBe(64000);
  });

  it('[U-BIL-10] 合計は3つの料金の和に等しい', () => {
    const result = calcMonthlyBilling(base);
    expect(result.total).toBe(result.storageFee + result.inboundFee + result.outboundFee);
  });

  it('[U-BIL-11] 実績がなければ合計は0円', () => {
    const result = calcMonthlyBilling({
      storageDays: 0, locationCount: 0, storageFeePerLocationPerDay: 0,
      inboundLines: 0, outboundLines: 0, inboundFeePerLine: 0, outboundFeePerLine: 0,
    });
    expect(result.total).toBe(0);
  });
});

describe('daysInMonth', () => {
  it('[U-BIL-12] 1月は31日', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
  });

  it('[U-BIL-13] 平年の2月は28日', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
  });

  it('[U-BIL-14] うるう年の2月は29日', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
  });

  it('[U-BIL-15] 4月は30日', () => {
    expect(daysInMonth(2026, 4)).toBe(30);
  });

  it('[U-BIL-16] 12月は31日（年をまたがない）', () => {
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});
