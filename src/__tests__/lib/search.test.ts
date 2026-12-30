import { toLikePattern } from '@/lib/utils/search';

describe('toLikePattern', () => {
  it('前後に % を付ける', () => {
    expect(toLikePattern('ケーブル')).toBe('%ケーブル%');
  });

  it('特殊文字を文字そのものとして扱う', () => {
    expect(toLikePattern('100%_\\')).toBe('%100\\%\\_\\\\%');
  });
});
