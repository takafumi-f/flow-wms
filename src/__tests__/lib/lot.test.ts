import {
  validateLotNumber,
  validateSerialNumber,
  daysUntilExpiry,
  classifyLotStatus,
  isLotExpired,
} from '@/lib/utils/lot';

describe('validateLotNumber', () => {
  it('[U-LOT-01] ロット番号に英数字と記号（- _ .）を使える', () => {
    expect(validateLotNumber('LOT-001')).toBe(true);
    expect(validateLotNumber('ABC123')).toBe(true);
    expect(validateLotNumber('lot_2026.01')).toBe(true);
  });

  it('[U-LOT-02] 空のロット番号は受け付けない', () => {
    expect(validateLotNumber('')).toBe(false);
  });

  it('[U-LOT-03] ロット番号は100文字まで', () => {
    expect(validateLotNumber('A'.repeat(101))).toBe(false);
    expect(validateLotNumber('A'.repeat(100))).toBe(true);
  });

  it('[U-LOT-04] 空白やその他の記号は受け付けない', () => {
    expect(validateLotNumber('LOT 001')).toBe(false);
    expect(validateLotNumber('LOT@001')).toBe(false);
    expect(validateLotNumber('LOT#001')).toBe(false);
  });
});

describe('validateSerialNumber', () => {
  it('[U-LOT-05] シリアル番号に英数字と記号を使える', () => {
    expect(validateSerialNumber('SN-20260101-001')).toBe(true);
    expect(validateSerialNumber('ABC123XYZ')).toBe(true);
  });

  it('[U-LOT-06] 空のシリアル番号は受け付けない', () => {
    expect(validateSerialNumber('')).toBe(false);
  });

  it('[U-LOT-07] シリアル番号は100文字まで', () => {
    expect(validateSerialNumber('X'.repeat(101))).toBe(false);
  });
});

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

describe('isLotExpired', () => {
  const ref = new Date('2026-06-25T00:00:00.000Z');

  it('[U-LOT-16] 期限を過ぎたロットを期限切れと判定する', () => {
    expect(isLotExpired(new Date('2026-06-20T00:00:00.000Z'), ref)).toBe(true);
  });

  it('[U-LOT-17] 期限前のロットは期限切れとしない', () => {
    expect(isLotExpired(new Date('2026-07-01T00:00:00.000Z'), ref)).toBe(false);
  });
});

describe('基準日を省略した場合は日本時間の今日で判定する', () => {
  afterEach(() => jest.useRealTimers());

  const june24 = new Date('2026-06-24T00:00:00.000Z');
  const june25 = new Date('2026-06-25T00:00:00.000Z');

  it('[U-LOT-18] 日本時間の0時を過ぎたら、前日が期限のものを期限切れとする', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-24T15:00:00Z')); // 6/25 0:00 JST
    expect(classifyLotStatus(june24)).toBe('expired');
    expect(isLotExpired(june24)).toBe(true);
    expect(classifyLotStatus(june25)).toBe('expiring_soon');
    expect(daysUntilExpiry(june25)).toBe(0);
  });

  it('[U-LOT-19] 期限の当日は、日本時間の23:59まで期限切れとしない', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-24T14:59:59Z')); // 6/24 23:59 JST
    expect(classifyLotStatus(june24)).toBe('expiring_soon');
  });
});
