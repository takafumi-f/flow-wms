import { NotFoundMessage } from '@/components/layout/not-found-message';

// 存在しないデータの画面を開いたとき。サイドバーは残る
export default function NotFound() {
  return <NotFoundMessage />;
}
