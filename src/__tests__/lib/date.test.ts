import { getTokyoDate } from '@/lib/utils/date';

describe('getTokyoDate', () => {
  it('UTCの15時を境に、日本時間の日付が変わる', () => {
    expect(getTokyoDate(new Date('2026-06-30T14:59:59Z'))).toBe('2026-06-30');
    expect(getTokyoDate(new Date('2026-06-30T15:00:00Z'))).toBe('2026-07-01');
  });
});
