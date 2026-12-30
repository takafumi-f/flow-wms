import {
  getNextShippingSort, getPaging, parsePage, parseShippingSort,
} from '@/lib/utils/list';

it('[U-LST-01] ページ番号でない値は、1ページ目とする', () => {
  expect(parsePage('2')).toBe(2);
  for (const value of [undefined, '', '0', '-1', '1.5', 'abc', '99999999999', ['2', '3']]) {
    expect(parsePage(value)).toBe(1);
  }
});

it('[U-LST-02] ページごとの表示範囲を求める', () => {
  expect(getPaging(1, 120, 50)).toEqual({ page: 1, lastPage: 3, offset: 0, first: 1, last: 50 });
  expect(getPaging(3, 120, 50)).toEqual({ page: 3, lastPage: 3, offset: 100, first: 101, last: 120 });
  expect(getPaging(1, 50, 50).lastPage).toBe(1);
  expect(getPaging(1, 51, 50).lastPage).toBe(2);
});

it('[U-LST-03] 最後のページを超えたら、最後のページにする', () => {
  expect(getPaging(9, 120, 50)).toMatchObject({ page: 3, offset: 100 });
  expect(getPaging(9, 0, 50)).toMatchObject({ page: 1, offset: 0 });
});

it('[U-LST-04] 出荷指示一覧は、指定がなければ優先度の高い順にする', () => {
  const initial = { sort: 'priority', order: 'desc' };
  expect(parseShippingSort({})).toEqual(initial);
  expect(parseShippingSort({ sort: 'unknown', order: 'unknown' })).toEqual(initial);
  expect(parseShippingSort({ sort: 'requiredDate' })).toEqual({ sort: 'requiredDate', order: 'asc' });
  expect(parseShippingSort({ sort: 'requiredDate', order: 'desc' }))
    .toEqual({ sort: 'requiredDate', order: 'desc' });
});

it('[U-LST-05] 同じ見出しは昇順と降順を切り替え、別の見出しは決まった順番から始める', () => {
  const next = getNextShippingSort({ sort: 'priority', order: 'desc' }, 'priority');
  expect(next).toEqual({ sort: 'priority', order: 'asc' });
  expect(getNextShippingSort(next, 'priority')).toEqual({ sort: 'priority', order: 'desc' });
  expect(getNextShippingSort(next, 'requiredDate')).toEqual({ sort: 'requiredDate', order: 'asc' });
  expect(getNextShippingSort({ sort: 'requiredDate', order: 'desc' }, 'priority'))
    .toEqual({ sort: 'priority', order: 'desc' });
});
