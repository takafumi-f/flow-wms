import { isLowStock, calcShippingUrgency, buildKpiSummary } from '@/lib/utils/kpi';

describe('isLowStock', () => {
  it('[U-KPI-01] 発注点がなければ低在庫としない', () => {
    expect(isLowStock(0, null)).toBe(false);
    expect(isLowStock(100, null)).toBe(false);
  });

  it('[U-KPI-02] 在庫が発注点と同じなら低在庫とする', () => {
    expect(isLowStock(10, 10)).toBe(true);
  });

  it('[U-KPI-03] 在庫が発注点を下回れば低在庫とする', () => {
    expect(isLowStock(5, 10)).toBe(true);
  });

  it('[U-KPI-04] 在庫が発注点を上回れば低在庫としない', () => {
    expect(isLowStock(11, 10)).toBe(false);
  });

  it('[U-KPI-05] 在庫が0なら低在庫とする', () => {
    expect(isLowStock(0, 1)).toBe(true);
  });
});

describe('calcShippingUrgency', () => {
  it('[U-KPI-06] 出荷待ちが10件未満なら通常', () => {
    expect(calcShippingUrgency(0)).toBe('normal');
    expect(calcShippingUrgency(9)).toBe('normal');
  });

  it('[U-KPI-07] 出荷待ちが10件以上なら警告', () => {
    expect(calcShippingUrgency(10)).toBe('warning');
    expect(calcShippingUrgency(49)).toBe('warning');
  });

  it('[U-KPI-08] 出荷待ちが50件以上なら緊急', () => {
    expect(calcShippingUrgency(50)).toBe('critical');
    expect(calcShippingUrgency(100)).toBe('critical');
  });

  it('[U-KPI-09] 緊急度のしきい値を変えられる', () => {
    const thresholds = { warning: 5, critical: 20 };
    expect(calcShippingUrgency(4, thresholds)).toBe('normal');
    expect(calcShippingUrgency(5, thresholds)).toBe('warning');
    expect(calcShippingUrgency(19, thresholds)).toBe('warning');
    expect(calcShippingUrgency(20, thresholds)).toBe('critical');
  });
});

describe('buildKpiSummary', () => {
  const base = {
    todayReceiving: 5,
    todayShipping: 10,
    pendingReceiving: 2,
    pendingShipping: 3,
    lowStockItems: 1,
    totalSkus: 100,
  };

  it('[U-KPI-16] 元の件数をそのまま含める', () => {
    const result = buildKpiSummary(base);
    expect(result.todayReceiving).toBe(5);
    expect(result.todayShipping).toBe(10);
    expect(result.pendingReceiving).toBe(2);
    expect(result.pendingShipping).toBe(3);
    expect(result.lowStockItems).toBe(1);
    expect(result.totalSkus).toBe(100);
  });

  it('[U-KPI-17] 出荷待ちの件数から通常と判定する', () => {
    expect(buildKpiSummary({ ...base, pendingShipping: 3 }).shippingUrgency).toBe('normal');
  });

  it('[U-KPI-18] 出荷待ちの件数から警告と判定する', () => {
    expect(buildKpiSummary({ ...base, pendingShipping: 15 }).shippingUrgency).toBe('warning');
  });

  it('[U-KPI-19] 出荷待ちの件数から緊急と判定する', () => {
    expect(buildKpiSummary({ ...base, pendingShipping: 60 }).shippingUrgency).toBe('critical');
  });
});
