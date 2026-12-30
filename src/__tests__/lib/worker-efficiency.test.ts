import { detectWorkerEfficiencyDrop, sortBySeverity } from '@/lib/utils/alert';

describe('detectWorkerEfficiencyDrop', () => {
  const baseline = { count: 120, hours: 10 }; // 12.0件/h

  it('[U-WRK-01] 20%以上の低下は警告、40%以上は緊急', () => {
    expect(detectWorkerEfficiencyDrop({ count: 18, hours: 2 }, baseline)).toMatchObject({
      type: 'low_efficiency', severity: 'warning',
      message: '作業効率 25.0% 低下（現在: 9/h, 基準: 12/h）',
    });
    expect(detectWorkerEfficiencyDrop({ count: 14, hours: 2 }, baseline)).toMatchObject({
      severity: 'critical',
    });
  });

  it('[U-WRK-02] 低下が20%未満、または向上している場合は対象外', () => {
    expect(detectWorkerEfficiencyDrop({ count: 20, hours: 2 }, baseline)).toBeNull();
    expect(detectWorkerEfficiencyDrop({ count: 40, hours: 2 }, baseline)).toBeNull();
  });

  it('[U-WRK-03] 件数が少ない場合は判定しない', () => {
    expect(detectWorkerEfficiencyDrop({ count: 9, hours: 9 }, baseline)).toBeNull();
    expect(detectWorkerEfficiencyDrop({ count: 10, hours: 10 }, { count: 29, hours: 1 })).toBeNull();
    expect(detectWorkerEfficiencyDrop({ count: 0, hours: 0 }, { count: 0, hours: 0 })).toBeNull();
  });

  it('[U-WRK-04] 1時間あたりの件数は、小数1桁に丸める', () => {
    expect(detectWorkerEfficiencyDrop({ count: 10, hours: 3 }, { count: 100, hours: 7 })?.message)
      .toContain('現在: 3.3/h, 基準: 14.3/h');
  });

  it('[U-WRK-06] 判定に必要な最小の件数なら判定する', () => {
    expect(detectWorkerEfficiencyDrop({ count: 10, hours: 2 }, { count: 30, hours: 3 }))
      .toMatchObject({ severity: 'critical' });
  });
});

describe('sortBySeverity', () => {
  it('[U-WRK-05] 重要度の高い順に並べ、同じ重要度では元の順番を保つ', () => {
    const alerts = [
      { id: 1, severity: 'warning' as const },
      { id: 2, severity: 'critical' as const },
      { id: 3, severity: 'info' as const },
      { id: 4, severity: 'critical' as const },
    ];
    expect(sortBySeverity(alerts).map((a) => a.id)).toEqual([2, 4, 1, 3]);
  });
});
