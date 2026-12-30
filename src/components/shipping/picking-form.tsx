'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import type { PickingCandidate } from '@/types';

interface Line {
  id: string;
  item_code: string;
  item_name: string;
  unit: string;
  ordered_qty: number;
  picked_qty: number;
  location_code: string | null;
  lot_number: string | null;
  status: string;
}

interface Order {
  id: string;
  order_number: string;
  status: string;
  lines: Line[];
}

export function PickingForm({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [pickingLine, setPickingLine] = useState<Line | null>(null);
  const [candidates, setCandidates] = useState<PickingCandidate[] | null>(null);
  const [inventoryId, setInventoryId] = useState('');
  const [pickedQty, setPickedQty] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const activeLineId = useRef<string | null>(null);

  useEffect(() => {
    fetch(`/api/shipping/${orderId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setOrder(await res.json());
      })
      .catch(() => setError('出荷指示の読み込みに失敗しました。画面を再読み込みしてください'));
  }, [orderId]);

  function selectCandidate(line: Line, candidate: PickingCandidate) {
    setInventoryId(candidate.inventoryId);
    setPickedQty(Math.min(line.ordered_qty - line.picked_qty, candidate.availableQty));
  }

  async function openLine(line: Line) {
    activeLineId.current = line.id;
    setPickingLine(line);
    setCandidates(null);
    setInventoryId('');
    setError('');

    const res = await fetch(`/api/shipping/${orderId}/picking?lineId=${line.id}`).catch(() => null);
    const data: PickingCandidate[] | null = res?.ok ? await res.json() : null;
    // 取得中に別の明細へ切り替えた場合は、古い結果を使わない
    if (activeLineId.current !== line.id) return;
    if (!data) {
      setError('在庫の取得に失敗しました。もう一度お試しください');
      return;
    }

    setCandidates(data);
    const first = data.find((c) => !c.isExpired);
    if (first) selectCandidate(line, first);
  }

  function closeLine() {
    activeLineId.current = null;
    setPickingLine(null);
    setCandidates(null);
    setInventoryId('');
    setError('');
  }

  async function handlePick() {
    if (!pickingLine) return;
    setError('');
    setIsLoading(true);

    try {
      const res = await fetch(`/api/shipping/${orderId}/picking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineId: pickingLine.id, pickedQty, inventoryId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        // 他の作業で在庫が変わっている場合があるため、一覧を最新にしてから理由を表示する
        await openLine(pickingLine);
        setError(data?.error ?? 'ピッキングに失敗しました');
        return;
      }

      // 再取得
      const updated = await fetch(`/api/shipping/${orderId}`);
      if (!updated.ok) {
        closeLine();
        return;
      }
      const data: Order = await updated.json();
      setOrder(data);

      // 1つの棚で足りない場合は、残りを別の在庫から続けて選べるようにする
      const line = data.lines.find((l) => l.id === pickingLine.id);
      if (line && line.status !== 'completed') await openLine(line);
      else closeLine();
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  if (!order) {
    return error
      ? <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
      : <div className="p-6 text-gray-500">読み込み中...</div>;
  }

  const selected = candidates?.find((c) => c.inventoryId === inventoryId);
  const maxQty = pickingLine && selected
    ? Math.min(pickingLine.ordered_qty - pickingLine.picked_qty, selected.availableQty)
    : 0;
  const isValidQty = Number.isInteger(pickedQty) && pickedQty >= 1 && pickedQty <= maxQty;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <Link href={`/shipping/${orderId}`} className="text-sm text-blue-600 hover:underline">
          ← 出荷詳細へ
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">
          ピッキング: {order.order_number}
        </h1>
      </div>

      {/* ピッキング明細一覧 */}
      <Card>
        <CardHeader><CardTitle>ピッキングリスト</CardTitle></CardHeader>
        <Table>
          <Thead>
            <Tr>
              <Th>商品</Th>
              <Th className="text-right">必要数</Th>
              <Th className="text-right">ピッキング済</Th>
              <Th>状態</Th>
              <Th></Th>
            </Tr>
          </Thead>
          <Tbody>
            {order.lines.map((line) => (
              <Tr key={line.id} className={pickingLine?.id === line.id ? 'bg-blue-50' : ''}>
                <Td>
                  <p className="font-mono text-xs">{line.item_code}</p>
                  <p className="text-sm">{line.item_name}</p>
                </Td>
                <Td className="text-right">{line.ordered_qty} {line.unit}</Td>
                <Td className="text-right">{line.picked_qty} {line.unit}</Td>
                <Td>
                  <Badge variant={
                    line.status === 'completed' ? 'success' :
                    line.status === 'picking' ? 'info' : 'outline'
                  }>
                    {line.status === 'completed' ? '完了' :
                     line.status === 'picking' ? 'ピッキング中' : '待機中'}
                  </Badge>
                </Td>
                <Td>
                  {line.status !== 'completed' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openLine(line)}
                      disabled={isLoading}
                    >
                      ピック
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Card>

      {order.status === 'packed' && (
        <Link href={`/shipping/${orderId}/inspect`} className="inline-block">
          <Button>検品・出荷確定へ</Button>
        </Link>
      )}

      {/* ピッキング入力フォーム */}
      {pickingLine && (
        <Card>
          <CardHeader>
            <CardTitle>ピッキング入力: {pickingLine.item_name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-gray-600">
              必要数: <strong>{pickingLine.ordered_qty - pickingLine.picked_qty} {pickingLine.unit}</strong>
            </p>
            {!candidates && !error && <p className="text-sm text-gray-500">在庫を確認中...</p>}
            {candidates?.length === 0 && (
              <p className="text-sm text-gray-600">ピッキングできる在庫がありません。</p>
            )}
            {candidates && candidates.length > 0 && (
              <>
                <p className="text-sm text-gray-600">
                  取り出す在庫を選んでください（期限の近い順、入荷の古い順）
                </p>
                <Table>
                  <Thead>
                    <Tr>
                      <Th></Th>
                      <Th>棚コード</Th>
                      <Th>ロット</Th>
                      <Th>期限</Th>
                      <Th>入荷日</Th>
                      <Th className="text-right">残数</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {candidates.map((c) => (
                      <Tr key={c.inventoryId} className={inventoryId === c.inventoryId ? 'bg-blue-50' : ''}>
                        <Td>
                          <input
                            type="radio"
                            name="inventory"
                            id={`inventory-${c.inventoryId}`}
                            checked={inventoryId === c.inventoryId}
                            disabled={c.isExpired}
                            onChange={() => selectCandidate(pickingLine, c)}
                          />
                        </Td>
                        <Td className="font-mono">
                          <label htmlFor={`inventory-${c.inventoryId}`} className="cursor-pointer">
                            {c.locationCode}
                          </label>
                        </Td>
                        <Td className="font-mono text-xs">
                          {c.lotNumber ?? '-'}
                          {c.serialNumber && <p>S/N: {c.serialNumber}</p>}
                        </Td>
                        <Td>
                          {c.expiryDate ?? '-'}
                          {c.isExpired && <Badge variant="danger" className="ml-2">期限切れ</Badge>}
                        </Td>
                        <Td>{c.receivedDate}</Td>
                        <Td className="text-right">{c.availableQty} {pickingLine.unit}</Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </>
            )}
            <Input
              label="ピッキング数量"
              type="number"
              min={1}
              max={maxQty}
              value={pickedQty}
              onChange={(e) => setPickedQty(Number(e.target.value))}
              disabled={!selected}
            />
            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
            )}
            <div className="flex gap-3">
              <Button onClick={handlePick} isLoading={isLoading} disabled={!isValidQty || isLoading}>
                ピッキング確定
              </Button>
              <Button variant="secondary" onClick={closeLine} disabled={isLoading}>
                キャンセル
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
