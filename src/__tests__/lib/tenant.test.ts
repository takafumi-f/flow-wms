import {
  getPlanLimits,
  isWithinPlanLimit,
  calcUsagePercent,
  getUpgradeRecommendation,
} from '@/lib/utils/tenant';

describe('getPlanLimits', () => {
  it('[U-TEN-01] フリープランの上限', () => {
    const limits = getPlanLimits('free');
    expect(limits.maxOrdersPerMonth).toBe(100);
    expect(limits.maxUsers).toBe(2);
    expect(limits.maxWarehouses).toBe(1);
  });

  it('[U-TEN-02] スタータープランの上限', () => {
    const limits = getPlanLimits('starter');
    expect(limits.maxOrdersPerMonth).toBe(3000);
    expect(limits.maxUsers).toBe(10);
    expect(limits.maxWarehouses).toBe(1);
  });

  it('[U-TEN-03] グロースプランの上限', () => {
    const limits = getPlanLimits('growth');
    expect(limits.maxOrdersPerMonth).toBe(30000);
    expect(limits.maxWarehouses).toBe(3);
  });

  it('[U-TEN-04] エンタープライズプランは無制限', () => {
    const limits = getPlanLimits('enterprise');
    expect(limits.maxOrdersPerMonth).toBe(Infinity);
    expect(limits.maxUsers).toBe(Infinity);
    expect(limits.maxWarehouses).toBe(Infinity);
  });
});

describe('isWithinPlanLimit', () => {
  it('[U-TEN-05] 上限より少なければ追加できる', () => {
    expect(isWithinPlanLimit(50, 100)).toBe(true);
  });

  it('[U-TEN-06] 上限に達していれば追加できない', () => {
    expect(isWithinPlanLimit(100, 100)).toBe(false);
  });

  it('[U-TEN-07] 上限を超えていれば追加できない', () => {
    expect(isWithinPlanLimit(101, 100)).toBe(false);
  });

  it('[U-TEN-08] 無制限なら常に追加できる', () => {
    expect(isWithinPlanLimit(999999, Infinity)).toBe(true);
  });
});

describe('calcUsagePercent', () => {
  it('[U-TEN-09] 無制限なら使用率は0%', () => {
    expect(calcUsagePercent(500, Infinity)).toBe(0);
  });

  it('[U-TEN-10] 上限が0なら使用率は0%（0で割るエラーにならない）', () => {
    expect(calcUsagePercent(10, 0)).toBe(0);
  });

  it('[U-TEN-11] 使用率を計算する', () => {
    expect(calcUsagePercent(50, 100)).toBe(50);
    expect(calcUsagePercent(1, 4)).toBe(25);
  });

  it('[U-TEN-12] 使用率は100%を超えない', () => {
    expect(calcUsagePercent(200, 100)).toBe(100);
  });

  it('[U-TEN-13] 使用率は整数に丸める', () => {
    expect(calcUsagePercent(1, 3)).toBe(33);
  });
});

describe('getUpgradeRecommendation', () => {
  it('[U-TEN-14] 使用率80%未満なら上位プランを勧めない', () => {
    expect(getUpgradeRecommendation('free', 79)).toBeNull();
  });

  it('[U-TEN-15] 使用率80%で1つ上のプランを勧める', () => {
    expect(getUpgradeRecommendation('free', 80)).toBe('starter');
    expect(getUpgradeRecommendation('starter', 80)).toBe('growth');
    expect(getUpgradeRecommendation('growth', 80)).toBe('enterprise');
  });

  it('[U-TEN-16] 最上位プランには勧めない', () => {
    expect(getUpgradeRecommendation('enterprise', 100)).toBeNull();
  });

  it('[U-TEN-17] 使用率80%超でも上位プランを勧める', () => {
    expect(getUpgradeRecommendation('free', 99)).toBe('starter');
  });
});
