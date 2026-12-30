import {
  classifyDiscrepancySeverity,
  detectStockDiscrepancy,
  detectEfficiencyDrop,
  detectExpiryAlert,
} from '@/lib/utils/alert';

describe('classifyDiscrepancySeverity', () => {
  it('[U-ALT-01] 差異5%未満は「情報」', () => {
    expect(classifyDiscrepancySeverity(0)).toBe('info');
    expect(classifyDiscrepancySeverity(4.9)).toBe('info');
  });

  it('[U-ALT-02] 差異5%以上20%未満は「警告」', () => {
    expect(classifyDiscrepancySeverity(5)).toBe('warning');
    expect(classifyDiscrepancySeverity(19)).toBe('warning');
  });

  it('[U-ALT-03] 差異20%以上は「緊急」', () => {
    expect(classifyDiscrepancySeverity(20)).toBe('critical');
    expect(classifyDiscrepancySeverity(100)).toBe('critical');
  });
});

describe('detectStockDiscrepancy', () => {
  it('[U-ALT-04] 帳簿も実数も0なら対象外', () => {
    expect(detectStockDiscrepancy(0, 0)).toBeNull();
  });

  it('[U-ALT-05] 差異が5%未満なら対象外', () => {
    // diff = |100 - 96| / 100 * 100 = 4% < 5%
    expect(detectStockDiscrepancy(100, 96)).toBeNull();
  });

  it('[U-ALT-06] 差異が5%以上なら在庫差異として警告する', () => {
    // diff = |100 - 90| / 100 * 100 = 10%
    const alert = detectStockDiscrepancy(100, 90);
    expect(alert).not.toBeNull();
    expect(alert?.type).toBe('stock_discrepancy');
    expect(alert?.severity).toBe('warning');
  });

  it('[U-ALT-07] 差異が20%以上なら緊急にする', () => {
    const alert = detectStockDiscrepancy(100, 70);
    expect(alert?.severity).toBe('critical');
  });

  it('[U-ALT-08] しきい値を変えると、対象になる範囲が変わる', () => {
    // diff = |100 - 92| / 100 * 100 = 8%
    expect(detectStockDiscrepancy(100, 92, 10)).toBeNull();
    expect(detectStockDiscrepancy(100, 92, 5)).not.toBeNull();
  });

  it('[U-ALT-09] 帳簿が0で実数があれば緊急にする', () => {
    // systemQty=0, countedQty=5: base=max(0,1)=1, diff=500%
    const alert = detectStockDiscrepancy(0, 5);
    expect(alert).not.toBeNull();
    expect(alert?.severity).toBe('critical');
  });

  it('[U-ALT-10] 判定に使った数量を結果に含める', () => {
    const alert = detectStockDiscrepancy(100, 50);
    expect(alert?.metadata).toMatchObject({ systemQty: 100, countedQty: 50 });
  });

  it('[U-ALT-21] 差異がちょうど5%なら対象にする', () => {
    expect(detectStockDiscrepancy(100, 95)?.severity).toBe('warning');
  });

  it('[U-ALT-22] 文言に差異の割合と数量を表示する', () => {
    expect(detectStockDiscrepancy(100, 90)?.message)
      .toBe('在庫差異 10.0%（システム: 100, 実数: 90）');
  });

  it('[U-ALT-23] 帳簿にある在庫が1つもなければ緊急にする', () => {
    expect(detectStockDiscrepancy(10, 0)?.severity).toBe('critical');
  });
});

describe('detectEfficiencyDrop', () => {
  it('[U-ALT-11] 基準の実績が0なら判定しない', () => {
    expect(detectEfficiencyDrop(50, 0)).toBeNull();
  });

  it('[U-ALT-12] 低下が20%未満なら対象外', () => {
    // drop = (100 - 85) / 100 * 100 = 15% < 20%
    expect(detectEfficiencyDrop(85, 100)).toBeNull();
  });

  it('[U-ALT-13] 低下が20%以上40%未満なら警告する', () => {
    // drop = (100 - 75) / 100 * 100 = 25%
    const alert = detectEfficiencyDrop(75, 100);
    expect(alert).not.toBeNull();
    expect(alert?.type).toBe('low_efficiency');
    expect(alert?.severity).toBe('warning');
  });

  it('[U-ALT-14] 低下が40%以上なら緊急にする', () => {
    // drop = (100 - 50) / 100 * 100 = 50%
    const alert = detectEfficiencyDrop(50, 100);
    expect(alert?.severity).toBe('critical');
  });

  it('[U-ALT-15] しきい値を変えると、対象になる範囲が変わる', () => {
    // drop = 25%, threshold = 30% → null
    expect(detectEfficiencyDrop(75, 100, 30)).toBeNull();
  });

  it('[U-ALT-24] ちょうど20%は警告、ちょうど40%は緊急にする', () => {
    expect(detectEfficiencyDrop(80, 100)?.severity).toBe('warning');
    expect(detectEfficiencyDrop(60, 100)?.severity).toBe('critical');
  });
});

describe('detectExpiryAlert', () => {
  it('[U-ALT-16] 期限まで30日以内だけを対象にする', () => {
    expect(detectExpiryAlert('item-A', 31, 30)).toBeNull();
    expect(detectExpiryAlert('item-A', 30, 30)).not.toBeNull();
  });

  it('[U-ALT-17] 期限前なら警告する', () => {
    const alert = detectExpiryAlert('item-A', 10);
    expect(alert?.type).toBe('expiry');
    expect(alert?.severity).toBe('warning');
  });

  it('[U-ALT-18] 期限を過ぎたら緊急にする', () => {
    const alert = detectExpiryAlert('item-A', -1);
    expect(alert?.severity).toBe('critical');
  });

  it('[U-ALT-19] 文言に商品名を含める', () => {
    const alert = detectExpiryAlert('テスト商品', 5);
    expect(alert?.message).toContain('テスト商品');
  });

  it('[U-ALT-20] 対象にする日数を変えられる', () => {
    expect(detectExpiryAlert('item', 60, 90)).not.toBeNull();
    expect(detectExpiryAlert('item', 60, 30)).toBeNull();
  });

  it('[U-ALT-25] 期限の当日は、期限切れではなく警告にする', () => {
    const alert = detectExpiryAlert('商品A', 0);
    expect(alert?.severity).toBe('warning');
    expect(alert?.message).toContain('あと 0 日');
  });

  it('[U-ALT-26] 文言で、期限切れと残り日数を区別する', () => {
    expect(detectExpiryAlert('商品A', -1)?.message).toBe('商品A: 賞味期限 期限切れ');
    expect(detectExpiryAlert('商品A', 5)?.message).toBe('商品A: 賞味期限 あと 5 日');
  });
});
