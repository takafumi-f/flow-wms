import { NotFoundMessage } from '@/components/layout/not-found-message';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ページが見つかりません' };

// 存在しないURLを開いたとき
export default function NotFound() {
  return <main className="p-6"><NotFoundMessage /></main>;
}
