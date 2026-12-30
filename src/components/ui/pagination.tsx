import Link from 'next/link';
import type { Paging } from '@/lib/utils/list';

interface PaginationProps {
  path: string;
  params?: Record<string, string>; // ページを移っても残す条件（並び順や検索条件）
  paging: Paging;
  total: number;
}

export function Pagination({ path, params = {}, paging, total }: PaginationProps) {
  if (total === 0) return null;

  const { page, lastPage, first, last } = paging;
  const link = (target: number, label: string) => (
    <Link
      href={`${path}?${new URLSearchParams({ ...params, page: String(target) })}`}
      className="text-blue-600 hover:underline"
    >
      {label}
    </Link>
  );
  return (
    <nav
      aria-label="ページ送り"
      className="flex items-center justify-between px-4 py-3 text-sm text-gray-600"
    >
      <span>
        {first.toLocaleString('ja-JP')}〜{last.toLocaleString('ja-JP')}件 / 全{total.toLocaleString('ja-JP')}件
      </span>
      <div className="flex gap-4">
        {page > 1 && link(page - 1, '前へ')}
        {page < lastPage && link(page + 1, '次へ')}
      </div>
    </nav>
  );
}
