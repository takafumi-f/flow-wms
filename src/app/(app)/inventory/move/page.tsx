'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { InventoryDetail } from '@/types';

const MAX_RESULTS = 50;

export default function InventoryMovePage() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState<InventoryDetail[] | null>(null);
  const [selected, setSelected] = useState<InventoryDetail | null>(null);
  const [toLocationCode, setToLocationCode] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function select(row: InventoryDetail) {
    setSelected(row);
    setQuantity(String(row.availableQty));
    setError('');
  }

  async function handleSearch() {
    const q = keyword.trim();
    if (!q || isSearching) return;
    setError('');
    setMessage('');
    setSelected(null);
    setIsSearching(true);
    try {
      const res = await fetch(`/api/inventory/detail?q=${encodeURIComponent(q)}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setResults(null);
        setError(data?.error ?? '在庫の検索に失敗しました');
        return;
      }
      setResults(data);
      if (data.length === 1) select(data[0]);
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsSearching(false);
    }
  }

  async function handleMove() {
    if (!selected) return;
    setError('');
    setMessage('');
    setIsMoving(true);
    try {
      const destination = toLocationCode.trim();
      const res = await fetch('/api/inventory/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inventoryId: selected.id,
          toLocationCode: destination,
          quantity: Number(quantity),
          note: note.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? '移動に失敗しました');
        return;
      }
      setMessage(
        `${selected.itemName} を ${quantity} ${selected.unit}、${selected.locationCode} から ${destination} へ移動しました`,
      );
      // 続けて次の移動を行えるように、検索から始められる状態に戻す
      setSelected(null);
      setResults(null);
      setKeyword('');
      setToLocationCode('');
      setNote('');
      searchRef.current?.focus();
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsMoving(false);
    }
  }

  const qty = Number(quantity);
  const isValid =
    !!selected && !!toLocationCode.trim() &&
    Number.isInteger(qty) && qty >= 1 && qty <= selected.availableQty;

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <Link href="/inventory" className="text-sm text-blue-600 hover:underline">← 在庫一覧へ</Link>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">在庫移動</h1>
      </div>

      {message && (
        <p role="status" className="text-sm text-green-700 bg-green-50 rounded-md px-3 py-2">{message}</p>
      )}

      <Card>
        <CardHeader><CardTitle>移動元の在庫</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <Input
                ref={searchRef}
                id="inventory-search"
                label="棚コード・商品コード・商品名・バーコード"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  // 日本語入力の変換確定のEnterは無視する
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSearch();
                }}
                autoFocus
                autoComplete="off"
              />
            </div>
            <Button variant="secondary" onClick={handleSearch} isLoading={isSearching}>検索</Button>
          </div>
          {results?.length === 0 && (
            <p className="mt-3 text-sm text-gray-600">移動できる在庫が見つかりません。</p>
          )}
          {results?.length === MAX_RESULTS && (
            <p className="mt-3 text-sm text-gray-600">
              先頭の{MAX_RESULTS}件を表示しています。見つからない場合は、棚コードなどで絞り込んでください。
            </p>
          )}
        </CardContent>
        {results && results.length > 0 && (
          <Table>
            <Thead>
              <Tr>
                <Th></Th>
                <Th>棚コード</Th>
                <Th>商品</Th>
                <Th>ロット</Th>
                <Th>期限</Th>
                <Th className="text-right">有効在庫</Th>
              </Tr>
            </Thead>
            <Tbody>
              {results.map((row) => (
                <Tr key={row.id} className={selected?.id === row.id ? 'bg-blue-50' : ''}>
                  <Td>
                    <input
                      type="radio"
                      name="inventory"
                      id={`inventory-${row.id}`}
                      checked={selected?.id === row.id}
                      onChange={() => select(row)}
                    />
                  </Td>
                  <Td className="font-mono">
                    <label htmlFor={`inventory-${row.id}`} className="cursor-pointer">
                      {row.locationCode}
                    </label>
                  </Td>
                  <Td>
                    <p className="font-mono text-xs">{row.itemCode}</p>
                    <p className="text-sm">{row.itemName}</p>
                  </Td>
                  <Td className="font-mono text-xs">
                    {row.lotNumber ?? '-'}
                    {row.serialNumber && <p>S/N: {row.serialNumber}</p>}
                  </Td>
                  <Td>{row.expiryDate ?? '-'}</Td>
                  <Td className="text-right">{row.availableQty} {row.unit}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </Card>

      {selected && (
        <Card>
          <CardHeader><CardTitle>移動先</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Input
                id="to-location-code"
                label="移動先の棚コード *"
                value={toLocationCode}
                onChange={(e) => setToLocationCode(e.target.value)}
                placeholder="例: B-02-01-1"
                maxLength={50}
                autoComplete="off"
              />
              <Input
                id="move-quantity"
                label={`移動数量 *（最大 ${selected.availableQty} ${selected.unit}）`}
                type="number"
                min={1}
                max={selected.availableQty}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <Input
              id="move-note"
              label="備考"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
            <Button onClick={handleMove} isLoading={isMoving} disabled={!isValid || isMoving}>
              移動実行
            </Button>
          </CardContent>
        </Card>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
      )}
    </div>
  );
}
