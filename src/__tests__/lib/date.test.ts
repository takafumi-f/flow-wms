import {
  formatTokyoDate, formatTokyoDateTime, getTokyoDate, getTokyoDateDaysAgo,
} from '@/lib/utils/date';

describe('getTokyoDate', () => {
  it('[U-DAT-01] 日本時間の0時を境に、日付が変わる', () => {
    expect(getTokyoDate(new Date('2026-06-30T14:59:59Z'))).toBe('2026-06-30');
    expect(getTokyoDate(new Date('2026-06-30T15:00:00Z'))).toBe('2026-07-01');
  });

  it('[U-DAT-04] 指定した日数だけ前の日付を、日本時間で求める', () => {
    const now = new Date('2026-06-30T15:00:00Z');
    expect(getTokyoDateDaysAgo(0, now)).toBe('2026-07-01');
    expect(getTokyoDateDaysAgo(6, now)).toBe('2026-06-25');
  });
});

describe('日本時間での表示', () => {
  it('[U-DAT-02] UTCの日時を日本時間の日付で表示する', () => {
    expect(formatTokyoDate(new Date('2026-01-09T14:59:59Z'))).toBe('2026/1/9');
    expect(formatTokyoDate(new Date('2026-01-09T15:00:00Z'))).toBe('2026/1/10');
  });

  it('[U-DAT-03] UTCの日時を日本時間の日付と時刻で表示する', () => {
    expect(formatTokyoDateTime(new Date('2026-01-09T23:30:00Z'))).toBe('2026/1/10 8:30:00');
  });
});
