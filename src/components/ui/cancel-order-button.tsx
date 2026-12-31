'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

interface CancelOrderButtonProps {
  endpoint: string; // 入荷予定・出荷指示を更新するAPI
  target: '入荷予定' | '出荷指示';
  orderNumber: string;
  notice?: string; // 確認のときに、あわせて伝えること
}

export function CancelOrderButton({ endpoint, target, orderNumber, notice }: CancelOrderButtonProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleClick() {
    // ダイアログの［キャンセル］は「やめる」の意味になるため、どちらを押すかを書く
    const question = [
      `${target}「${orderNumber}」をキャンセルします。元には戻せません。`,
      notice,
      `${target}をキャンセルする場合は［OK］を押してください。`,
    ].filter(Boolean).join('\n\n');
    if (!window.confirm(question)) return;

    setError('');
    setIsLoading(true);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      if (res.ok) {
        router.refresh();
        return;
      }
      // 画面を更新するとこのボタンごと理由も消えることがあるため、失敗したときは更新しない
      const data = await res.json().catch(() => null);
      setError(data?.error ?? 'キャンセルに失敗しました');
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button variant="secondary" size="sm" className="text-red-600!" isLoading={isLoading} onClick={handleClick}>
        {target}をキャンセル
      </Button>
      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
      )}
    </div>
  );
}
