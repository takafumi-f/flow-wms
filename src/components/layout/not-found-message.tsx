import Link from 'next/link';

export function NotFoundMessage() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="text-xl font-semibold text-gray-900">ページが見つかりません</h1>
      <p className="text-sm text-gray-600">
        URLに誤りがあるか、対象のデータがありません。
      </p>
      <Link href="/" className="inline-block text-sm text-blue-600 hover:underline">
        ダッシュボードへ
      </Link>
    </div>
  );
}
