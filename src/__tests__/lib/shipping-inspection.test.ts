import {
  applyScan,
  getShipBlockReason,
  isInspectionComplete,
  type InspectionLine,
} from '@/lib/utils/shipping-inspection';

const lines: InspectionLine[] = [
  { id: 'a', itemCode: 'ITM001', barcode: '4901234567890', orderedQty: 2 },
  { id: 'b', itemCode: 'ITM002', barcode: null, orderedQty: 1 },
];

describe('applyScan', () => {
  it('[U-SIN-01] バーコードを1回スキャンするごとに1点数える', () => {
    expect(applyScan(lines, {}, '4901234567890')).toEqual({ ok: true, lineId: 'a', inspected: { a: 1 } });
  });

  it('[U-SIN-02] バーコードのない商品は、商品コードで照合できる', () => {
    expect(applyScan(lines, { a: 1 }, 'ITM002')).toEqual({
      ok: true,
      lineId: 'b',
      inspected: { a: 1, b: 1 },
    });
  });

  it('[U-SIN-03] 出荷指示にない商品は受け付けない', () => {
    expect(applyScan(lines, {}, '9999999999999')).toEqual({ ok: false, reason: 'NOT_IN_ORDER' });
  });

  it('[U-SIN-04] 出荷数を超えるスキャンは受け付けない', () => {
    expect(applyScan(lines, { a: 2 }, '4901234567890')).toEqual({ ok: false, reason: 'QTY_EXCEEDED' });
  });

  it('[U-SIN-05] 同じ商品が複数の明細にあれば、次の明細を数える', () => {
    const dup = [lines[0], { ...lines[0], id: 'c', orderedQty: 1 }];
    expect(applyScan(dup, { a: 2 }, '4901234567890')).toMatchObject({ ok: true, lineId: 'c' });
  });

  it('[U-SIN-06] 渡した検品数を直接変更しない', () => {
    const inspected = { a: 1 };
    applyScan(lines, inspected, '4901234567890');
    expect(inspected).toEqual({ a: 1 });
  });
});

describe('isInspectionComplete', () => {
  it('[U-SIN-07] 全明細の検品数が出荷数と一致したときだけ完了とする', () => {
    expect(isInspectionComplete(lines, { a: 2, b: 1 })).toBe(true);
    expect(isInspectionComplete(lines, { a: 2 })).toBe(false);
    expect(isInspectionComplete(lines, { a: 3, b: 1 })).toBe(false);
  });

  it('[U-SIN-08] 明細のない出荷指示は完了としない', () => {
    expect(isInspectionComplete([], {})).toBe(false);
  });
});

describe('getShipBlockReason', () => {
  const picked = [{ id: 'a', orderedQty: 2, pickedQty: 2 }];

  it('[U-SIN-09] ピッキングと検品が完了していれば出荷できる', () => {
    expect(getShipBlockReason('packed', picked, { a: 2 })).toBeNull();
  });

  it('[U-SIN-10] 出荷済み・キャンセル済みは出荷できない', () => {
    expect(getShipBlockReason('shipped', picked, { a: 2 })).toBe('ORDER_CLOSED');
    expect(getShipBlockReason('cancelled', picked, { a: 2 })).toBe('ORDER_CLOSED');
  });

  it('[U-SIN-11] ピッキングが完了していなければ出荷できない', () => {
    expect(getShipBlockReason('picking', picked, { a: 2 })).toBe('PICKING_INCOMPLETE');
    expect(
      getShipBlockReason('packed', [{ id: 'a', orderedQty: 2, pickedQty: 1 }], { a: 2 }),
    ).toBe('PICKING_INCOMPLETE');
  });

  it('[U-SIN-12] 検品数が一致しなければ出荷できない', () => {
    expect(getShipBlockReason('packed', picked, { a: 1 })).toBe('INSPECTION_INCOMPLETE');
  });

  it('[U-SIN-13] 複数の明細のうち1つでも未ピッキングなら出荷できない', () => {
    const partlyPicked = [...picked, { id: 'b', orderedQty: 1, pickedQty: 0 }];
    expect(getShipBlockReason('packed', partlyPicked, { a: 2, b: 1 })).toBe('PICKING_INCOMPLETE');
  });
});
