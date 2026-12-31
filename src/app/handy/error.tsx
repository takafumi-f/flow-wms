'use client';

import { HandyHeader } from '@/components/handy/handy-header';
import { Button } from '@/components/ui/button';

export default function HandyError({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <HandyHeader title="画面を表示できませんでした" backHref="/handy" backLabel="メニュー" />
      <p className="mb-4 text-base text-gray-600">
        時間をおいて、もう一度お試しください。続く場合は、管理者に連絡してください。
      </p>
      <Button className="h-14 w-full text-lg!" onClick={() => retry()}>もう一度読み込む</Button>
    </div>
  );
}
