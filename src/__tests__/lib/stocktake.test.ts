import { allocateDifference, needsRecount } from '@/lib/utils/stocktake';

describe('needsRecount', () => {
  it('差が5%を超える場合だけ true', () => {
    expect(needsRecount(100, 100)).toBe(false);
    expect(needsRecount(100, 95)).toBe(false);
    expect(needsRecount(100, 105)).toBe(false);
    expect(needsRecount(100, 94)).toBe(true);
    expect(needsRecount(100, 106)).toBe(true);
  });

  it('帳簿が0のときは、1つでもあれば true', () => {
    expect(needsRecount(0, 0)).toBe(false);
    expect(needsRecount(0, 1)).toBe(true);
  });
});

describe('allocateDifference', () => {
  const rows = [
    { id: 'near', quantity: 5, reservedQty: 0 },
    { id: 'far', quantity: 10, reservedQty: 4 },
  ];

  it('差異がなければ何も変えない', () => {
    expect(allocateDifference(rows, 0)).toEqual([]);
  });

  it('不足は、期限の近い行から減らす', () => {
    expect(allocateDifference(rows, -3)).toEqual([{ id: 'near', before: 5, after: 2 }]);
    expect(allocateDifference(rows, -7)).toEqual([
      { id: 'near', before: 5, after: 0 },
      { id: 'far', before: 10, after: 8 },
    ]);
  });

  it('引当分までは減らせるが、引当数は下回れない', () => {
    expect(allocateDifference(rows, -11)).toEqual([
      { id: 'near', before: 5, after: 0 },
      { id: 'far', before: 10, after: 4 },
    ]);
    expect(allocateDifference(rows, -12)).toBeNull();
  });

  it('過剰は、期限の最も遠い行に加える', () => {
    expect(allocateDifference(rows, 2)).toEqual([{ id: 'far', before: 10, after: 12 }]);
  });

  it('対象の行がなければ null', () => {
    expect(allocateDifference([], 2)).toBeNull();
    expect(allocateDifference([], -2)).toBeNull();
  });
});
