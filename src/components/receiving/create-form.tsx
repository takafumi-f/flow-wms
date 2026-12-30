'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { SearchSelect } from '@/components/ui/search-select';

interface Line { key: number; itemId: string; orderedQty: number; lotNumber: string; }

export function ReceivingCreateForm() {
  const router = useRouter();
  const [supplierId, setSupplierId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [lines, setLines] = useState<Line[]>([{ key: 0, itemId: '', orderedQty: 1, lotNumber: '' }]);
  const nextKey = useRef(1);
  const [error, setError] = useState('');

  const addLine = () => {
    const key = nextKey.current++;
    setLines((prev) => [...prev, { key, itemId: '', orderedQty: 1, lotNumber: '' }]);
  };
  const removeLine = (i: number) => setLines((prev) => prev.filter((_, idx) => idx !== i));

  const updateLine = (i: number, field: Exclude<keyof Line, 'key'>, value: string | number) => {
    setLines((prev) => prev.map((l, idx) => idx === i ? { ...l, [field]: value } : l));
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.currentTarget);

    const payload = {
      orderNumber: form.get('orderNumber'),
      supplierId: supplierId || null,
      expectedDate: form.get('expectedDate') || null,
      note: form.get('note') || null,
      lines: lines.filter((l) => l.itemId).map((l) => ({
        itemId: l.itemId,
        orderedQty: Number(l.orderedQty),
        lotNumber: l.lotNumber || null,
      })),
    };

    if (payload.lines.length === 0) {
      setError('明細を1件以上入力してください');
      return;
    }

    setIsLoading(true);
    const res = await fetch('/api/receiving', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    setIsLoading(false);
    if (res.ok) {
      router.push('/receiving');
    } else {
      const data = await res.json();
      setError(data.error ?? '登録に失敗しました');
    }
  }

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">入荷予定登録</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>基本情報</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Input label="入荷番号" name="orderNumber" required placeholder="RCV-2026-XXX" />
            <SearchSelect
              endpoint="/api/partners?type=supplier"
              label="仕入先"
              ariaLabel="仕入先"
              placeholder="コードか名前で検索（任意）"
              onSelect={setSupplierId}
            />
            <Input label="入荷予定日" name="expectedDate" type="date" />
            <Input label="備考" name="note" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>明細</CardTitle>
              <Button type="button" variant="secondary" size="sm" onClick={addLine}>
                ＋ 行追加
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {lines.map((line, i) => (
              <div key={line.key} className="flex gap-2 items-end">
                <div className="flex-1">
                  <SearchSelect
                    endpoint="/api/items"
                    label={i === 0 ? '商品' : undefined}
                    ariaLabel={`${i + 1}行目の商品`}
                    onSelect={(itemId) => updateLine(i, 'itemId', itemId)}
                  />
                </div>
                <div className="w-24">
                  <Input
                    label={i === 0 ? '数量' : undefined}
                    type="number"
                    min={1}
                    value={line.orderedQty}
                    onChange={(e) => updateLine(i, 'orderedQty', Number(e.target.value))}
                  />
                </div>
                <div className="w-32">
                  <Input
                    label={i === 0 ? 'ロット番号' : undefined}
                    value={line.lotNumber}
                    onChange={(e) => updateLine(i, 'lotNumber', e.target.value)}
                    placeholder="任意"
                  />
                </div>
                {lines.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeLine(i)}
                    className="text-red-500 mb-0.5"
                  >
                    ✕
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {error && (
          <p className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
        )}

        <div className="flex gap-3">
          <Button type="submit" isLoading={isLoading}>登録する</Button>
          <Button type="button" variant="secondary" onClick={() => router.back()}>
            キャンセル
          </Button>
        </div>
      </form>
    </div>
  );
}
