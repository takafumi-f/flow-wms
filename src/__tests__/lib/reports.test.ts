import { getAxisMax } from '@/lib/utils/chart';
import {
  buildInventoryReport, toDailyCsv, toInventoryCsv, toOperationsCsv, type InventoryStock,
} from '@/lib/utils/reports';

const DATE = '2026-06-24';
const stock = (overrides: Partial<InventoryStock> = {}): InventoryStock => ({
  code: 'I-1', name: '商品1', unit: '個', quantity: 10, unitPrice: 100, reorderPoint: null,
  availableQty: 10, daysToExpiry: null, ...overrides,
});
const toLines = (csv: string) => csv.replace('\uFEFF', '').trimEnd().split('\r\n');

describe('buildInventoryReport', () => {
  const warningsOf = (overrides: Partial<InventoryStock>) => (
    buildInventoryReport(DATE, true, [stock(overrides)]).items[0].warnings
  );

  it('[U-RPT-01] 在庫金額と、全体の合計を計算する', () => {
    const { items, summary } = buildInventoryReport(DATE, true, [
      stock({ quantity: 30, unitPrice: 500 }), stock({ quantity: 0, reorderPoint: 5 }), stock({ daysToExpiry: 3 }),
    ]);
    expect(items.map((i) => i.amount)).toEqual([15000, 0, 1000]);
    expect(summary).toEqual({
      itemCount: 2, quantity: 40, amount: 16000, lowStockItemCount: 1, expiringItemCount: 1,
    });
  });

  it('[U-RPT-02] 在庫数が発注点と同じか少なければ、注意を付ける', () => {
    expect([11, 10, 0].map((quantity) => warningsOf({ quantity, reorderPoint: 10 })))
      .toEqual([[], ['発注点以下'], ['発注点以下']]);
  });

  it('[U-RPT-03] 期限まで30日以内なら注意を、過ぎていれば期限切れを付ける', () => {
    expect([31, 30, 0, -1].map((daysToExpiry) => warningsOf({ daysToExpiry })))
      .toEqual([[], ['期限30日以内'], ['期限30日以内'], ['期限切れ']]);
  });

  it('[U-RPT-04] 過去の日付では、期限の近い品目数を空にする', () => {
    expect(buildInventoryReport(DATE, false, [stock({ availableQty: null })]).summary.expiringItemCount).toBeNull();
  });
});

describe('レポートのCSV', () => {
  it('[U-RPT-05] 入出荷日報は、入荷と出荷を区分で分けて出力する', () => {
    const order = { orderNumber: 'N-1', partnerName: null, itemCount: 2, quantity: 1200 };
    const section = { itemCount: 2, quantity: 1200, orders: [order] };
    expect(toLines(toDailyCsv({ date: DATE, receiving: section, shipping: section }))).toEqual([
      '日付,区分,番号,取引先,品目数,数量',
      '2026-06-24,入荷,N-1,,2,1200',
      '2026-06-24,出荷,N-1,,2,1200',
    ]);
  });

  it('[U-RPT-06] 在庫レポートは、複数の注意を1つの欄にまとめて出力する', () => {
    const report = buildInventoryReport(DATE, true, [stock({ reorderPoint: 10, daysToExpiry: 1 })]);
    expect(toLines(toInventoryCsv(report))[1]).toBe('2026-06-24,I-1,商品1,10,10,個,100,1000,発注点以下・期限30日以内');
  });

  it('[U-RPT-07] 作業実績は、作業者別と日別の2つの表を出力する', () => {
    expect(toLines(toOperationsCsv({
      dateFrom: DATE, dateTo: DATE,
      workers: [{
        name: '作業者', receivingCount: 1, receivingQty: 10, pickingCount: 0, pickingQty: 0,
        picksPerHour: null, workingDays: 1,
      }],
      days: [{ date: DATE, receivingCount: 1, pickingCount: 0 }],
    }))).toEqual([
      '期間,2026-06-24〜2026-06-24',
      '',
      '作業者,入荷検品 件数,入荷検品 数量,ピッキング 件数,ピッキング 数量,1時間あたりピッキング件数,作業日数',
      '作業者,1,10,0,0,,1',
      '',
      '日付,入荷検品 件数,ピッキング 件数',
      '2026-06-24,1,0',
    ]);
  });
});

describe('getAxisMax', () => {
  it('[U-RPT-08] グラフの縦軸は、最大値以上の、半分にできるきりのよい数にする', () => {
    expect([0, 1, 3, 9, 10, 11, 45, 100, 101, 999].map(getAxisMax))
      .toEqual([2, 2, 4, 10, 10, 20, 60, 100, 200, 1000]);
  });
});
