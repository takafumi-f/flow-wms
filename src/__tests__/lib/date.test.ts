import { formatTokyoDate, formatTokyoDateTime, getTokyoDate } from '@/lib/utils/date';

describe('getTokyoDate', () => {
  it('[U-DAT-01] 日本時間の0時を境に、日付が変わる', () => {
    expect(getTokyoDate(new Date('2026-06-30T14:59:59Z'))).toBe('2026-06-30');
    expect(getTokyoDate(new Date('2026-06-30T15:00:00Z'))).toBe('2026-07-01');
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
