import {
  parseLocationCode,
  isValidLocationCode,
  buildLocationCode,
  compareLocationCodes,
  isSameZone,
  sortLocationCodes,
} from '@/lib/utils/location';

describe('parseLocationCode', () => {
  it('[U-LOC-01] 棚コードをゾーン・通路・棚・段に分ける', () => {
    const result = parseLocationCode('A-01-02-3');
    expect(result).toEqual({ zone: 'A', aisle: '01', bay: '02', level: '3' });
  });

  it('[U-LOC-02] 2文字のゾーンも扱える', () => {
    const result = parseLocationCode('AB-01-01-1');
    expect(result).toEqual({ zone: 'AB', aisle: '01', bay: '01', level: '1' });
  });

  it('[U-LOC-03] 形式が違うコードは受け付けない', () => {
    expect(parseLocationCode('invalid')).toBeNull();
    expect(parseLocationCode('A-1-2-3')).toBeNull();    // aisle must be 2 digits
    expect(parseLocationCode('A-01-2-3')).toBeNull();   // bay must be 2 digits
    expect(parseLocationCode('')).toBeNull();
  });

  it('[U-LOC-04] 小文字のゾーンは受け付けない', () => {
    expect(parseLocationCode('a-01-01-1')).toBeNull();
  });

  it('[U-LOC-05] 2桁の段も扱える', () => {
    const result = parseLocationCode('A-01-01-10');
    expect(result?.level).toBe('10');
  });
});

describe('isValidLocationCode', () => {
  it('[U-LOC-06] 正しい形式のコードを有効と判定する', () => {
    expect(isValidLocationCode('A-01-01-1')).toBe(true);
    expect(isValidLocationCode('Z-99-99-9')).toBe(true);
    expect(isValidLocationCode('BC-01-02-3')).toBe(true);
  });

  it('[U-LOC-07] 正しくない形式のコードを無効と判定する', () => {
    expect(isValidLocationCode('1-01-01-1')).toBe(false);   // zone must be letters
    expect(isValidLocationCode('A-1-01-1')).toBe(false);    // aisle must be 2 digits
    expect(isValidLocationCode('A-01-01')).toBe(false);     // missing level
    expect(isValidLocationCode('')).toBe(false);
    expect(isValidLocationCode('RECV-001')).toBe(false);
  });
});

describe('buildLocationCode', () => {
  it('[U-LOC-08] ゾーン・通路・棚・段から棚コードを作る', () => {
    expect(buildLocationCode({ zone: 'A', aisle: '01', bay: '02', level: '3' })).toBe('A-01-02-3');
  });

  it('[U-LOC-09] 通路と棚は2桁にそろえる', () => {
    expect(buildLocationCode({ zone: 'B', aisle: '5', bay: '3', level: '1' })).toBe('B-05-03-1');
  });
});

describe('compareLocationCodes', () => {
  it('[U-LOC-10] ゾーンの順に並べる', () => {
    expect(compareLocationCodes('B-01-01-1', 'A-01-01-1')).toBeGreaterThan(0);
    expect(compareLocationCodes('A-01-01-1', 'B-01-01-1')).toBeLessThan(0);
  });

  it('[U-LOC-11] 同じゾーンでは通路の順に並べる', () => {
    expect(compareLocationCodes('A-02-01-1', 'A-01-01-1')).toBeGreaterThan(0);
    expect(compareLocationCodes('A-01-01-1', 'A-02-01-1')).toBeLessThan(0);
  });

  it('[U-LOC-12] 同じ通路では棚の順に並べる', () => {
    expect(compareLocationCodes('A-01-02-1', 'A-01-01-1')).toBeGreaterThan(0);
  });

  it('[U-LOC-13] 同じ棚では段の順に並べる', () => {
    expect(compareLocationCodes('A-01-01-2', 'A-01-01-1')).toBeGreaterThan(0);
  });

  it('[U-LOC-14] 同じコードは同じ順位とする', () => {
    expect(compareLocationCodes('A-01-01-1', 'A-01-01-1')).toBe(0);
  });

  it('[U-LOC-15] 形式が違うコードは末尾に並べる', () => {
    expect(compareLocationCodes('RECV-001', 'A-01-01-1')).toBeGreaterThan(0);
    expect(compareLocationCodes('A-01-01-1', 'RECV-001')).toBeLessThan(0);
  });
});

describe('isSameZone', () => {
  it('[U-LOC-16] 同じゾーンなら true', () => {
    expect(isSameZone('A-01-01-1', 'A-02-03-2')).toBe(true);
  });

  it('[U-LOC-17] 違うゾーンなら false', () => {
    expect(isSameZone('A-01-01-1', 'B-01-01-1')).toBe(false);
  });

  it('[U-LOC-18] 形式が違うコードは同じゾーンとしない', () => {
    expect(isSameZone('RECV-001', 'A-01-01-1')).toBe(false);
  });
});

describe('sortLocationCodes', () => {
  it('[U-LOC-19] 複数の棚コードを順番に並べ替える', () => {
    const codes = ['C-01-01-1', 'A-03-01-1', 'A-01-02-1', 'B-01-01-1', 'A-01-01-2', 'A-01-01-1'];
    const sorted = sortLocationCodes(codes);
    expect(sorted).toEqual([
      'A-01-01-1',
      'A-01-01-2',
      'A-01-02-1',
      'A-03-01-1',
      'B-01-01-1',
      'C-01-01-1',
    ]);
  });

  it('[U-LOC-20] 元の一覧は変更しない', () => {
    const original = ['B-01-01-1', 'A-01-01-1'];
    sortLocationCodes(original);
    expect(original[0]).toBe('B-01-01-1');
  });
});
