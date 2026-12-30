'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { StocktakeLine } from '@/lib/stocktake';
import { needsRecount } from '@/lib/utils/stocktake';

const MAX_VISIBLE = 200;

interface CountListProps {
  stocktakeId: string;
  initialLines: StocktakeLine[];
  canCount: boolean;
  canFinish: boolean; // 確定・中止ができるか
  isHandy?: boolean;
}

export function CountList({
  stocktakeId,
  initialLines,
  canCount,
  canFinish,
  isHandy = false,
}: CountListProps) {
  const router = useRouter();
  const [lines, setLines] = useState(initialLines);
  const [loadedLines, setLoadedLines] = useState(initialLines);
  const [keyword, setKeyword] = useState('');
  const [isUncountedOnly, setIsUncountedOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // 画面の再取得で、他の人が記録した内容を反映する
  if (initialLines !== loadedLines) {
    setLoadedLines(initialLines);
    setLines(initialLines);
  }

  const locationCode = keyword.trim().toLowerCase();
  const filtered = lines.filter(
    (l) =>
      l.locationCode.toLowerCase().includes(locationCode) &&
      (!isUncountedOnly || l.countedQty === null),
  );
  const visible = filtered.slice(0, MAX_VISIBLE);
  const countedCount = lines.filter((l) => l.countedQty !== null).length;
  const differenceCount = lines.filter(
    (l) => l.countedQty !== null && l.countedQty !== l.systemQty,
  ).length;

  async function handleFinish(action: 'complete' | 'cancel') {
    const question = action === 'complete'
      ? `差異が${differenceCount}件あります。在庫に反映して、棚卸を確定しますか？`
      : '棚卸を中止しますか？記録した実棚数は在庫に反映されません。';
    if (!window.confirm(question)) return;

    setError('');
    setIsLoading(true);
    try {
      const res = await fetch(`/api/stocktakes/${stocktakeId}/${action}`, { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok) setError(data?.error ?? '処理に失敗しました');
      router.refresh();
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  function renderCount(line: StocktakeLine) {
    if (!canCount) return line.countedQty ?? '-';
    return (
      <CountInput
        key={line.id}
        stocktakeId={stocktakeId}
        line={line}
        isHandy={isHandy}
        onCounted={(result) =>
          setLines((prev) => prev.map((l) => (l.id === line.id ? { ...l, ...result } : l)))
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-700">
          カウント済み: <strong>{countedCount} / {lines.length}</strong> 件　差異: <strong>{differenceCount}</strong> 件
        </p>
        {canFinish && (
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => handleFinish('cancel')} disabled={isLoading}>
              中止
            </Button>
            <Button
              onClick={() => handleFinish('complete')}
              isLoading={isLoading}
              disabled={countedCount < lines.length || isLoading}
            >
              棚卸を確定
            </Button>
          </div>
        )}
      </div>
      {canFinish && countedCount < lines.length && (
        <p className="text-sm text-gray-500">すべての明細をカウントすると確定できます。</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <div className={isHandy ? 'w-full' : 'w-72'}>
          <Input
            id="location-filter"
            label="棚コードで絞り込み"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              // 続けて次の棚をスキャンすると、前の棚コードが置き換わるようにする
              if (e.key === 'Enter') e.currentTarget.select();
            }}
            onFocus={(e) => e.target.select()}
            autoFocus
            autoComplete="off"
            className={isHandy ? 'h-14! text-lg!' : ''}
          />
        </div>
        {canCount && (
          <label className="flex items-center gap-2 py-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={isUncountedOnly}
              onChange={(e) => setIsUncountedOnly(e.target.checked)}
              className={isHandy ? 'h-6 w-6' : ''}
            />
            未カウントのみ
          </label>
        )}
      </div>
      {filtered.length > MAX_VISIBLE && (
        <p className="text-sm text-gray-600">
          {filtered.length}件のうち{MAX_VISIBLE}件を表示しています。棚コードで絞り込んでください。
        </p>
      )}
      {filtered.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-500">該当する明細がありません</p>
      )}

      {isHandy ? (
        <ul className="space-y-3">
          {visible.map((line) => (
            <li key={line.id} className="space-y-3 rounded-xl border-2 border-gray-200 bg-white p-4">
              <div>
                <p className="font-mono text-xl font-bold">{line.locationCode}</p>
                <p className="text-base">{line.itemCode} {line.itemName}</p>
                {line.lotNumber && <p className="font-mono text-base">ロット: {line.lotNumber}</p>}
                <p className="text-base">
                  帳簿 {line.systemQty} {line.unit}　差異 <Difference line={line} />
                </p>
              </div>
              {renderCount(line)}
            </li>
          ))}
        </ul>
      ) : visible.length > 0 && (
        <Card>
          <Table>
            <Thead>
              <Tr>
                <Th>棚コード</Th>
                <Th>商品</Th>
                <Th>ロット</Th>
                <Th className="text-right">帳簿数</Th>
                <Th className="text-right">実棚数</Th>
                <Th className="text-right">差異</Th>
              </Tr>
            </Thead>
            <Tbody>
              {visible.map((line) => (
                <Tr key={line.id}>
                  <Td className="font-mono">{line.locationCode}</Td>
                  <Td>
                    <p className="font-mono text-xs">{line.itemCode}</p>
                    <p>{line.itemName}</p>
                  </Td>
                  <Td className="font-mono text-xs">{line.lotNumber ?? '-'}</Td>
                  <Td className="text-right">{line.systemQty} {line.unit}</Td>
                  <Td className="text-right">{renderCount(line)}</Td>
                  <Td className="text-right"><Difference line={line} /></Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function Difference({ line }: { line: StocktakeLine }) {
  if (line.countedQty === null) return <span className="text-gray-400">-</span>;
  const diff = line.countedQty - line.systemQty;
  if (diff === 0) return <span>0</span>;
  return <strong className="text-red-600">{diff > 0 ? `+${diff}` : diff}</strong>;
}

interface CountInputProps {
  stocktakeId: string;
  line: StocktakeLine;
  isHandy: boolean;
  onCounted: (result: Pick<StocktakeLine, 'systemQty' | 'countedQty'>) => void;
}

function CountInput({ stocktakeId, line, isHandy, onCounted }: CountInputProps) {
  const [value, setValue] = useState(line.countedQty?.toString() ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleCount() {
    if (isLoading) return;
    const countedQty = Number(value);
    if (value.trim() === '' || !Number.isInteger(countedQty) || countedQty < 0) {
      setError('0以上の整数で入力してください');
      return;
    }
    if (
      needsRecount(line.systemQty, countedQty) &&
      !window.confirm(
        `帳簿数との差が大きくなっています（帳簿 ${line.systemQty} / 実棚 ${countedQty}）。\n数え直して間違いがなければ、OKを押してください。`,
      )
    ) return;

    setError('');
    setIsLoading(true);
    try {
      const res = await fetch(`/api/stocktakes/${stocktakeId}/count`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineId: line.id, countedQty }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) onCounted({ systemQty: data.systemQty, countedQty: data.countedQty });
      else setError(data?.error ?? '記録に失敗しました');
    } catch {
      setError('通信に失敗しました');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div>
      <div className={`flex items-center gap-2 ${isHandy ? '' : 'justify-end'}`}>
        <div className={isHandy ? 'flex-1' : 'w-24'}>
          <Input
            id={`count-${line.id}`}
            aria-label={`${line.locationCode} ${line.itemCode} の実棚数`}
            type="number"
            inputMode="numeric"
            min={0}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleCount();
            }}
            className={isHandy ? 'h-14! text-lg!' : 'text-right'}
          />
        </div>
        <Button
          variant={line.countedQty === null ? 'primary' : 'secondary'}
          size={isHandy ? 'lg' : 'sm'}
          className={isHandy ? 'h-14 text-lg!' : 'whitespace-nowrap'}
          onClick={handleCount}
          isLoading={isLoading}
        >
          {line.countedQty === null ? '記録' : '再記録'}
        </Button>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
