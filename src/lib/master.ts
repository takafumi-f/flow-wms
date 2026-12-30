import { toLikePattern } from '@/lib/utils/search';

export const MASTER_LIST_LIMIT = 200;

export type MasterSearchParams = Promise<Record<string, string | string[] | undefined>>;

// マスタ一覧の検索条件（?q=検索語&inactive=1）を読み取る
export async function parseMasterSearch(searchParams: MasterSearchParams) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q.trim() : '';
  return {
    q,
    pattern: toLikePattern(q),
    showInactive: params.inactive === '1',
  };
}
