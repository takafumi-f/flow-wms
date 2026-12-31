import { Button } from '@/components/ui/button';

// 画面の読み込みに失敗したとき。原因はサーバーのログに残るため、画面には出さない
export function LoadErrorMessage({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="text-xl font-semibold text-gray-900">画面を表示できませんでした</h1>
      <p className="text-sm text-gray-600">
        時間をおいて、もう一度お試しください。続く場合は、管理者に連絡してください。
      </p>
      <Button variant="secondary" onClick={() => retry()}>もう一度読み込む</Button>
    </div>
  );
}
