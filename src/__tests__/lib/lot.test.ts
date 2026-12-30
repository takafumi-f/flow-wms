import { daysUntilExpiry, classifyLotStatus } from '@/lib/utils/lot';

describe('daysUntilExpiry', () => {
  const ref = new Date('2026-06-25T00:00:00.000Z');

  it('[U-LOT-08] 期限までの日数を返す', () => {
    const expiry = new Date('2026-07-25T00:00:00.000Z');
    expect(daysUntilExpiry(expiry, ref)).toBe(30);
  });

  it('[U-LOT-09] 期限を過ぎていれば負の日数を返す', () => {
    const expiry = new Date('2026-06-24T00:00:00.000Z');
    expect(daysUntilExpiry(expiry, ref)).toBe(-1);
  });

  it('[U-LOT-10] 期限の当日は0を返す', () => {
    // 同日 0時: ms差=0, ceil(0) = 0
    const expiry = new Date('2026-06-25T00:00:00.000Z');
    expect(daysUntilExpiry(expiry, ref)).toBe(0);
  });
});

describe('classifyLotStatus', () => {
  const ref = new Date('2026-06-25T00:00:00.000Z');

  it('[U-LOT-11] 期限がなければ有効', () => {
    expect(classifyLotStatus(null, 30, ref)).toBe('valid');
  });

  it('[U-LOT-12] 期限を過ぎていれば期限切れ', () => {
    const past = new Date('2026-06-01T00:00:00.000Z');
    expect(classifyLotStatus(past, 30, ref)).toBe('expired');
  });

  it('[U-LOT-13] 期限まで30日以内なら期限間近', () => {
    const soon = new Date('2026-07-10T00:00:00.000Z');
    expect(classifyLotStatus(soon, 30, ref)).toBe('expiring_soon');
  });

  it('[U-LOT-14] 期限が30日より先なら有効', () => {
    const far = new Date('2026-08-01T00:00:00.000Z');
    expect(classifyLotStatus(far, 30, ref)).toBe('valid');
  });

  it('[U-LOT-15] 期限間近とする日数を変えられる', () => {
    const days15 = new Date('2026-07-10T00:00:00.000Z'); // 15 days away
    expect(classifyLotStatus(days15, 10, ref)).toBe('valid');
    expect(classifyLotStatus(days15, 20, ref)).toBe('expiring_soon');
  });

  it('[U-LOT-20] 期限間近は、ちょうど30日後まで', () => {
    expect(classifyLotStatus(new Date('2026-07-25T00:00:00.000Z'), 30, ref)).toBe('expiring_soon');
    expect(classifyLotStatus(new Date('2026-07-26T00:00:00.000Z'), 30, ref)).toBe('valid');
  });
});

describe('基準日を省略した場合は日本時間の今日で判定する', () => {
  afterEach(() => jest.useRealTimers());

  const june24 = new Date('2026-06-24T00:00:00.000Z');
  const june25 = new Date('2026-06-25T00:00:00.000Z');

  it('[U-LOT-18] 日本時間の0時を過ぎたら、前日が期限のものを期限切れとする', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-24T15:00:00Z')); // 6/25 0:00 JST
    expect(classifyLotStatus(june24)).toBe('expired');
    expect(classifyLotStatus(june25)).toBe('expiring_soon');
    expect(daysUntilExpiry(june25)).toBe(0);
  });

  it('[U-LOT-19] 期限の当日は、日本時間の23:59まで期限切れとしない', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-24T14:59:59Z')); // 6/24 23:59 JST
    expect(classifyLotStatus(june24)).toBe('expiring_soon');
  });
});
