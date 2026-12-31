'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { SearchSelect, type Option } from '@/components/ui/search-select';
import type { EditableReceivingOrder } from '@/lib/orders';

interface Line {
  key: number;
  item?: Option; // 修正する前の商品
  itemId: string;
  orderedQty: number;
  lotNumber: string;
  expiryDate: string;
}

const EMPTY_LINE = { itemId: '', orderedQty: 1, lotNumber: '', expiryDate: '' };

// 入荷予定の登録と修正。order を渡すと、その内容を修正する
export function ReceivingOrderForm({ order }: { order?: EditableReceivingOrder }) {
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(order?.supplier?.id ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [lines, setLines] = useState<Line[]>(() => (
    order
      ? order.lines.map((l, key) => ({
          key, item: l.item, itemId: l.item.id, orderedQty: l.orderedQty,
          lotNumber: l.lotNumber ?? '', expiryDate: l.expiryDate ?? '',
        }))
      : [{ key: 0, ...EMPTY_LINE }]
  ));
  const nextKey = useRef(lines.length);
  const [error, setError] = useState('');

  const addLine = () => {
    const key = nextKey.current++;
    setLines((prev) => [...prev, { key, ...EMPTY_LINE }]);
  };
  const removeLine = (i: number) => setLines((prev) => prev.filter((_, idx) => idx !== i));

  const updateLine = (i: number, field: Exclude<keyof Line, 'key' | 'item'>, value: string | number) => {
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
        expiryDate: l.expiryDate || null,
      })),
    };

    if (payload.lines.length === 0) {
      setError('明細を1件以上入力してください');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch(order ? `/api/receiving/${order.id}` : '/api/receiving', {
        method: order ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        router.push(order ? `/receiving/${order.id}` : '/receiving');
        return;
      }
      const data = await res.json().catch(() => null);
      setError(data?.error ?? (order ? '保存に失敗しました' : '登録に失敗しました'));
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">{order ? '入荷予定の修正' : '入荷予定登録'}</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>基本情報</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Input
              label="入荷番号"
              name="orderNumber"
              required
              maxLength={100}
              placeholder="RCV-2026-XXX"
              defaultValue={order?.orderNumber}
            />
            <SearchSelect
              endpoint="/api/partners?type=supplier"
              label="仕入先"
              ariaLabel="仕入先"
              placeholder="コードか名前で検索（任意）"
              defaultOption={order?.supplier}
              onSelect={setSupplierId}
            />
            <Input label="入荷予定日" name="expectedDate" type="date" defaultValue={order?.expectedDate ?? ''} />
            <Input label="備考" name="note" defaultValue={order?.note ?? ''} />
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
              // 幅が狭いときは、商品だけで1行使い、どの明細にも項目名を付ける
              <div
                key={line.key}
                className={`flex flex-wrap items-end gap-2 border-gray-200 max-md:not-first:border-t max-md:not-first:pt-3 md:flex-nowrap ${i > 0 ? 'md:[&_label]:hidden' : ''}`}
              >
                <div className="w-full md:w-auto md:flex-1">
                  <SearchSelect
                    endpoint="/api/items"
                    label="商品"
                    ariaLabel={`${i + 1}行目の商品`}
                    defaultOption={line.item}
                    onSelect={(itemId) => updateLine(i, 'itemId', itemId)}
                  />
                </div>
                <div className="w-24">
                  <Input
                    id={`qty-${line.key}`}
                    label="数量"
                    aria-label={`${i + 1}行目の数量`}
                    type="number"
                    min={1}
                    value={line.orderedQty}
                    onChange={(e) => updateLine(i, 'orderedQty', Number(e.target.value))}
                  />
                </div>
                <div className="w-32">
                  <Input
                    id={`lot-${line.key}`}
                    label="ロット番号"
                    aria-label={`${i + 1}行目のロット番号`}
                    value={line.lotNumber}
                    onChange={(e) => updateLine(i, 'lotNumber', e.target.value)}
                    placeholder="任意"
                    maxLength={100}
                  />
                </div>
                <div className="w-36">
                  <Input
                    id={`expiry-${line.key}`}
                    label="賞味期限"
                    aria-label={`${i + 1}行目の賞味期限`}
                    type="date"
                    value={line.expiryDate}
                    onChange={(e) => updateLine(i, 'expiryDate', e.target.value)}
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
          <Button type="submit" isLoading={isLoading}>{order ? '保存する' : '登録する'}</Button>
          <Button type="button" variant="secondary" onClick={() => router.back()}>
            キャンセル
          </Button>
        </div>
      </form>
    </div>
  );
}
