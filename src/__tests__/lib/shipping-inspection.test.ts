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
  it('counts one item per barcode scan', () => {
    expect(applyScan(lines, {}, '4901234567890')).toEqual({ ok: true, lineId: 'a', inspected: { a: 1 } });
  });

  it('accepts the item code when no barcode is registered', () => {
    expect(applyScan(lines, { a: 1 }, 'ITM002')).toEqual({
      ok: true,
      lineId: 'b',
      inspected: { a: 1, b: 1 },
    });
  });

  it('rejects an item that is not in the order', () => {
    expect(applyScan(lines, {}, '9999999999999')).toEqual({ ok: false, reason: 'NOT_IN_ORDER' });
  });

  it('rejects a scan beyond the ordered quantity', () => {
    expect(applyScan(lines, { a: 2 }, '4901234567890')).toEqual({ ok: false, reason: 'QTY_EXCEEDED' });
  });

  it('moves on to the next line when the same item is on several lines', () => {
    const dup = [lines[0], { ...lines[0], id: 'c', orderedQty: 1 }];
    expect(applyScan(dup, { a: 2 }, '4901234567890')).toMatchObject({ ok: true, lineId: 'c' });
  });

  it('does not modify the given counts', () => {
    const inspected = { a: 1 };
    applyScan(lines, inspected, '4901234567890');
    expect(inspected).toEqual({ a: 1 });
  });
});

describe('isInspectionComplete', () => {
  it('is true only when every line matches the ordered quantity', () => {
    expect(isInspectionComplete(lines, { a: 2, b: 1 })).toBe(true);
    expect(isInspectionComplete(lines, { a: 2 })).toBe(false);
    expect(isInspectionComplete(lines, { a: 3, b: 1 })).toBe(false);
  });

  it('is false for an order without lines', () => {
    expect(isInspectionComplete([], {})).toBe(false);
  });
});

describe('getShipBlockReason', () => {
  const picked = [{ id: 'a', orderedQty: 2, pickedQty: 2 }];

  it('allows shipping when picking and inspection are complete', () => {
    expect(getShipBlockReason('packed', picked, { a: 2 })).toBeNull();
  });

  it('blocks orders that are already shipped or cancelled', () => {
    expect(getShipBlockReason('shipped', picked, { a: 2 })).toBe('ORDER_CLOSED');
    expect(getShipBlockReason('cancelled', picked, { a: 2 })).toBe('ORDER_CLOSED');
  });

  it('blocks orders whose picking is not complete', () => {
    expect(getShipBlockReason('picking', picked, { a: 2 })).toBe('PICKING_INCOMPLETE');
    expect(
      getShipBlockReason('packed', [{ id: 'a', orderedQty: 2, pickedQty: 1 }], { a: 2 }),
    ).toBe('PICKING_INCOMPLETE');
  });

  it('blocks orders whose inspected quantity does not match', () => {
    expect(getShipBlockReason('packed', picked, { a: 1 })).toBe('INSPECTION_INCOMPLETE');
  });
});
