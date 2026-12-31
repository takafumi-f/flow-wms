'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { SearchSelect, type Option } from '@/components/ui/search-select';
import type { EditableShippingOrder } from '@/lib/orders';
import { formatShortage, getShortages, type ItemAvailability } from '@/lib/utils/shortage';

interface Line {
  key: number;
  item?: Option; // 修正する前の商品
  itemId: string;
  orderedQty: number;
}

const EMPTY_LINE = { itemId: '', orderedQty: 1 };

// 商品ごとの、出荷に使える在庫とほかの出荷指示の予定。itemIds はカンマ区切り
async function fetchAvailabilities(
  itemIds: string,
  orderId?: string,
  signal?: AbortSignal,
): Promise<ItemAvailability[]> {
  const params = new URLSearchParams({ itemIds, ...(orderId && { orderId }) });
  const res = await fetch(`/api/inventory/availability?${params}`, { signal });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

// 出荷指示の登録と修正。order を渡すと、その内容を修正する
export function ShippingOrderForm({ order }: { order?: EditableShippingOrder }) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(order?.customer?.id ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [lines, setLines] = useState<Line[]>(() => (
    order
      ? order.lines.map((l, key) => ({ key, item: l.item, itemId: l.item.id, orderedQty: l.orderedQty }))
      : [{ key: 0, ...EMPTY_LINE }]
  ));
  const nextKey = useRef(lines.length);
  const [error, setError] = useState('');
  const [availabilities, setAvailabilities] = useState<ItemAvailability[]>([]);

  const itemIds = [...new Set(lines.map((l) => l.itemId).filter(Boolean))].sort().join(',');
  const shortages = getShortages(lines, availabilities);

  useEffect(() => {
    if (!itemIds) return;
    const controller = new AbortController();
    fetchAvailabilities(itemIds, order?.id, controller.signal)
      .then(setAvailabilities)
      .catch(() => {}); // 登録するときに調べ直し、そこでも失敗したら伝える
    return () => controller.abort();
  }, [itemIds, order?.id]);

  const addLine = () => {
    const key = nextKey.current++;
    setLines((prev) => [...prev, { key, ...EMPTY_LINE }]);
  };
  const removeLine = (i: number) => setLines((prev) => prev.filter((_, idx) => idx !== i));
  const updateLine = (i: number, field: Exclude<keyof Line, 'key' | 'item'>, value: string | number) =>
    setLines((prev) => prev.map((l, idx) => idx === i ? { ...l, [field]: value } : l));

  // 最新の在庫で調べ直し、足りないときは登録してよいかを確認する
  async function confirmShortage(): Promise<boolean> {
    const action = order ? '保存' : '登録';
    let latest: ItemAvailability[];
    try {
      latest = await fetchAvailabilities(itemIds, order?.id);
    } catch {
      return window.confirm(`在庫が足りるかを確認できませんでした。このまま${action}しますか？`);
    }
    setAvailabilities(latest);
    const messages = getShortages(lines, latest).map((s) => {
      const rows = lines.flatMap((l, i) => (l.itemId === s.itemId ? [i + 1] : []));
      return `・明細の${rows.join('、')}行目: ${formatShortage(s)}`;
    });
    return messages.length === 0 || window.confirm([
      '在庫が足りない商品があります。',
      messages.join('\n'),
      `このまま${action}すると、足りない分が入荷するまで出荷できません。`
        + '数量を減らす場合は［キャンセル］を押して、明細を直してください。',
      `このまま${action}する場合は［OK］を押してください。`,
    ].join('\n\n'));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.currentTarget);

    const payload = {
      orderNumber: form.get('orderNumber'),
      customerId: customerId || null,
      pickingMethod: form.get('pickingMethod') || 'single',
      priority: Number(form.get('priority') || 5),
      requiredDate: form.get('requiredDate') || null,
      shippingCarrier: form.get('shippingCarrier') || null,
      shipToName: form.get('shipToName') || null,
      shipToPostal: form.get('shipToPostal') || null,
      shipToAddress: form.get('shipToAddress') || null,
      shipToTel: form.get('shipToTel') || null,
      note: form.get('note') || null,
      lines: lines.filter((l) => l.itemId).map((l) => ({
        itemId: l.itemId,
        orderedQty: Number(l.orderedQty),
      })),
    };

    if (payload.lines.length === 0) {
      setError('明細を1件以上入力してください');
      return;
    }

    setIsLoading(true);
    if (!await confirmShortage()) {
      setIsLoading(false);
      return;
    }
    try {
      const res = await fetch(order ? `/api/shipping/${order.id}` : '/api/shipping', {
        method: order ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        router.push(order ? `/shipping/${order.id}` : '/shipping');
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
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">{order ? '出荷指示の修正' : '出荷指示登録'}</h1>
      {order && (
        <p className="text-sm text-gray-600">
          印刷済みのピッキングリストには反映されません。保存した後に、印刷し直してください。
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>基本情報</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Input
              label="出荷番号"
              name="orderNumber"
              required
              maxLength={100}
              placeholder="SHP-2026-XXX"
              defaultValue={order?.orderNumber}
            />
            <SearchSelect
              endpoint="/api/partners?type=customer"
              label="顧客"
              ariaLabel="顧客"
              placeholder="コードか名前で検索（任意）"
              defaultOption={order?.customer}
              onSelect={setCustomerId}
            />
            <div className="grid grid-cols-2 gap-4">
              <Select
                label="ピッキング方式"
                name="pickingMethod"
                defaultValue={order?.pickingMethod}
                options={[
                  { value: 'single', label: 'シングルピッキング' },
                  { value: 'batch', label: 'バッチピッキング' },
                  { value: 'zone', label: 'ゾーンピッキング' },
                  { value: 'wave', label: 'ウェーブピッキング' },
                ]}
              />
              <Input label="出荷期日" name="requiredDate" type="date" defaultValue={order?.requiredDate ?? ''} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Select
                label="配送業者"
                name="shippingCarrier"
                defaultValue={order?.shippingCarrier ?? ''}
                options={[
                  { value: '', label: '未設定' },
                  { value: 'yamato', label: 'ヤマト運輸' },
                  { value: 'sagawa', label: '佐川急便' },
                  { value: 'japanpost', label: '日本郵便' },
                ]}
              />
              <Input
                label="優先度（1-10）"
                name="priority"
                type="number"
                min={1}
                max={10}
                defaultValue={order?.priority ?? 5}
              />
            </div>
            <Input label="備考" name="note" defaultValue={order?.note ?? ''} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>配送先</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Input
              label="届け先の名前"
              name="shipToName"
              maxLength={255}
              autoComplete="off"
              placeholder="空欄なら、納品書には顧客の名前を印刷します"
              defaultValue={order?.shipToName ?? ''}
            />
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="郵便番号"
                name="shipToPostal"
                maxLength={10}
                autoComplete="off"
                placeholder="100-0001"
                defaultValue={order?.shipToPostal ?? ''}
              />
              <Input
                label="電話番号"
                name="shipToTel"
                type="tel"
                maxLength={20}
                autoComplete="off"
                defaultValue={order?.shipToTel ?? ''}
              />
            </div>
            <Input
              label="住所"
              name="shipToAddress"
              maxLength={500}
              autoComplete="off"
              defaultValue={order?.shipToAddress ?? ''}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>明細</CardTitle>
              <Button type="button" variant="secondary" size="sm" onClick={addLine}>＋ 行追加</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {lines.map((line, i) => {
              const shortage = shortages.find((s) => s.itemId === line.itemId);
              return (
                <div key={line.key} className="space-y-1">
                  <div className="flex gap-2 items-end">
                    <div className="flex-1">
                      <SearchSelect
                        endpoint="/api/items"
                        label={i === 0 ? '商品' : undefined}
                        ariaLabel={`${i + 1}行目の商品`}
                        defaultOption={line.item}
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
                    {lines.length > 1 && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => removeLine(i)} className="text-red-500 mb-0.5">
                        ✕
                      </Button>
                    )}
                  </div>
                  {shortage && (
                    <p role="status" className="text-sm text-yellow-800 bg-yellow-50 rounded-md px-3 py-2">
                      在庫が足りません。{formatShortage(shortage)}
                    </p>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>

        {error && (
          <p className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
        )}

        <div className="flex gap-3">
          <Button type="submit" isLoading={isLoading}>{order ? '保存する' : '登録する'}</Button>
          <Button type="button" variant="secondary" onClick={() => router.back()}>キャンセル</Button>
        </div>
      </form>
    </div>
  );
}
