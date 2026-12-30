export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type Param = string | string[] | undefined;

export interface Paging {
  page: number;
  lastPage: number;
  offset: number;
  first: number; // このページの最初の行が、全体の何件目か
  last: number;
}

// URLのページ番号を読み取る。数字でなければ1ページ目とする
export function parsePage(value: Param): number {
  return typeof value === 'string' && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 1;
}

// 表示する範囲を求める。最後のページより大きいページ番号は、最後のページとして扱う
export function getPaging(requestedPage: number, total: number, pageSize: number): Paging {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, lastPage);
  const offset = (page - 1) * pageSize;
  return { page, lastPage, offset, first: offset + 1, last: Math.min(offset + pageSize, total) };
}

export type SortOrder = 'asc' | 'desc';

// 出荷指示一覧で並べ替えられる項目と、見出しを初めに押したときの順番
const SHIPPING_FIRST_ORDER = { priority: 'desc', requiredDate: 'asc' } as const;

export type ShippingSortKey = keyof typeof SHIPPING_FIRST_ORDER;

export interface ShippingSort {
  sort: ShippingSortKey;
  order: SortOrder;
}

export function parseShippingSort(params: { sort?: Param; order?: Param }): ShippingSort {
  const sort = params.sort === 'requiredDate' ? 'requiredDate' : 'priority';
  const order = params.order === 'asc' || params.order === 'desc'
    ? params.order
    : SHIPPING_FIRST_ORDER[sort];
  return { sort, order };
}

// 見出しを押したときの並び順。並べ替え中の見出しなら、昇順と降順を切り替える
export function getNextShippingSort(current: ShippingSort, key: ShippingSortKey): ShippingSort {
  if (current.sort !== key) return { sort: key, order: SHIPPING_FIRST_ORDER[key] };
  return { sort: key, order: current.order === 'asc' ? 'desc' : 'asc' };
}
