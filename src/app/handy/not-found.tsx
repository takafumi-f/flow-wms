import { HandyHeader } from '@/components/handy/handy-header';

export default function HandyNotFound() {
  return (
    <>
      <HandyHeader title="ページが見つかりません" backHref="/handy" backLabel="メニュー" />
      <p className="text-base text-gray-600">URLに誤りがあるか、対象のデータがありません。</p>
    </>
  );
}
