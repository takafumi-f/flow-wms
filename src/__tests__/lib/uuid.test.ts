import { isUuid } from '@/lib/utils/uuid';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('isUuid', () => {
  it('[U-UID-01] 正しい形式のIDを受け付ける', () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(true);
  });

  it('[U-UID-02] 正しくない形式のIDは受け付けない', () => {
    expect(isUuid('')).toBe(false);
    expect(isUuid(ID.slice(0, -1))).toBe(false);
    expect(isUuid(`x${ID}`)).toBe(false);
    expect(isUuid(`${ID}x`)).toBe(false);
    expect(isUuid(ID.replace('3f', 'zz'))).toBe(false);
  });
});
