import { buildBillingLines, getBillingPeriod, toBillingCsv } from '@/lib/utils/billing';

describe('getBillingPeriod', () => {
  it('過去の月は、月末までを集計する', () => {
    expect(getBillingPeriod(2026, 2, '2026-06-24')).toEqual({
      year: 2026, month: 2, firstDate: '2026-02-01', lastDate: '2026-02-28', isPartial: false,
    });
  });

  it('当月は、本日までを集計中として扱う', () => {
    expect(getBillingPeriod(2026, 6, '2026-06-24')).toMatchObject({
      lastDate: '2026-06-24', isPartial: true,
    });
    expect(getBillingPeriod(2026, 6, '2026-06-30')).toMatchObject({
      lastDate: '2026-06-30', isPartial: false,
    });
  });

  it('未来の月と不正な値は受け付けない', () => {
    expect(getBillingPeriod(2026, 7, '2026-06-24')).toBeNull();
    expect(getBillingPeriod(2027, 1, '2026-06-24')).toBeNull();
    expect(getBillingPeriod(2026, 13, '2026-06-24')).toBeNull();
    expect(getBillingPeriod(2026, 0, '2026-06-24')).toBeNull();
    expect(getBillingPeriod(NaN, 6, '2026-06-24')).toBeNull();
  });
});

describe('buildBillingLines / toBillingCsv', () => {
  const { lines, total } = buildBillingLines({
    storageLocationDays: 300, inboundLines: 40, outboundLines: 120,
  });

  it('標準単価で金額を計算する', () => {
    expect(lines.map((l) => l.amount)).toEqual([3000, 2000, 9600]);
    expect(total).toBe(14600);
  });

  it('BOM付き・CRLF区切りのCSVにする', () => {
    expect(toBillingCsv(lines, total)).toBe(
      '\uFEFF項目,数量,単位,単価,金額\r\n' +
      '保管料,300,棚・日,10,3000\r\n' +
      '入庫料,40,明細,50,2000\r\n' +
      '出荷料,120,明細,80,9600\r\n' +
      '合計（税抜）,,,,14600\r\n',
    );
  });
});
