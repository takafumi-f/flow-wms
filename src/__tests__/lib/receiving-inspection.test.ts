import {
  findLineByCode,
  getInspectionError,
  getRemainingQty,
} from '@/lib/utils/receiving-inspection';

const lines = [
  { id: 'l1', itemCode: 'ITM001', barcode: '4901234567890', orderedQty: 10, receivedQty: 10 },
  { id: 'l2', itemCode: 'ITM001', barcode: '4901234567890', orderedQty: 5, receivedQty: 2 },
  { id: 'l3', itemCode: 'ITM002', barcode: null, orderedQty: 3, receivedQty: 3 },
];

describe('getRemainingQty', () => {
  it('[U-RIN-01] 残数は、予定数と検品済み数の差で、負にはしない', () => {
    expect(getRemainingQty({ orderedQty: 5, receivedQty: 2 })).toBe(3);
    expect(getRemainingQty({ orderedQty: 5, receivedQty: 6 })).toBe(0);
  });
});

describe('findLineByCode', () => {
  it('[U-RIN-02] バーコードでも商品コードでも、未完了の明細を返す', () => {
    expect(findLineByCode(lines, '4901234567890')).toEqual({ ok: true, line: lines[1] });
    expect(findLineByCode(lines, 'ITM001')).toEqual({ ok: true, line: lines[1] });
  });

  it('[U-RIN-03] 入荷予定にない商品と、検品済みの商品を区別する', () => {
    expect(findLineByCode(lines, 'ITM999')).toEqual({ ok: false, reason: 'NOT_IN_ORDER' });
    expect(findLineByCode(lines, 'ITM002')).toEqual({ ok: false, reason: 'COMPLETED' });
  });
});

describe('getInspectionError', () => {
  const rule = { lotManaged: false, expiryManaged: false, remainingQty: 5 };
  const input = { quantity: 5, lotNumber: null, expiryDate: null };

  it('[U-RIN-04] 残数以内なら登録できる', () => {
    expect(getInspectionError(rule, input)).toBeNull();
  });

  it('[U-RIN-08] 最小の数量である1個を登録できる', () => {
    expect(getInspectionError(rule, { ...input, quantity: 1 })).toBeNull();
  });

  it.each([0, -1, 1.5, NaN])('[U-RIN-05] 数量 %p は登録できない', (quantity) => {
    expect(getInspectionError(rule, { ...input, quantity })).toMatch('1以上の整数');
  });

  it('[U-RIN-06] 残数を超えると登録できない', () => {
    expect(getInspectionError(rule, { ...input, quantity: 6 })).toMatch('残数（5）');
  });

  it('[U-RIN-07] ロット管理品はロット、期限管理品は賞味期限が必要', () => {
    expect(getInspectionError({ ...rule, lotManaged: true }, input)).toMatch('ロット番号');
    expect(getInspectionError({ ...rule, expiryManaged: true }, input)).toMatch('賞味期限');
    expect(getInspectionError(
      { ...rule, lotManaged: true, expiryManaged: true },
      { ...input, lotNumber: 'L1', expiryDate: '2027-01-31' },
    )).toBeNull();
  });
});
