import { connection } from 'next/server';
import { NotFoundMessage } from '@/components/layout/not-found-message';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ページが見つかりません' };

// 存在しないURLを開いたとき
export default async function NotFound() {
  await connection(); // 表示のたびに変わるCSPの番号を付けるため、ビルド時に作らない
  return <main className="p-6"><NotFoundMessage /></main>;
}
