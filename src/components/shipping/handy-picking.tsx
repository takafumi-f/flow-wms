'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { orderPendingLines, selectByLocation } from '@/lib/utils/handy-picking';
import type { PickingCandidate } from '@/types';

export interface HandyPickingLine {
  id: string;
  itemCode: string;
  itemName: string;
  unit: string;
  barcode: string | null;
  orderedQty: number;
  pickedQty: number;
}

interface HandyPickingProps {
  orderId: string;
  initialLines: HandyPickingLine[];
}

type Step = 'location' | 'item' | 'quantity';

const inputClass = 'h-14! text-lg!';
const buttonClass = 'h-14 w-full text-lg!';

export function HandyPicking({ orderId, initialLines }: HandyPickingProps) {
  const scanRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState(initialLines);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<PickingCandidate[] | null>(null);
  const [picked, setPicked] = useState<PickingCandidate | null>(null);
  const [step, setStep] = useState<Step>('location');
  const [code, setCode] = useState('');
  const [quantity, setQuantity] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const pending = orderPendingLines(lines, skippedIds);
  const line = pending[0];
  const lineId = line?.id;
  const remaining = line ? line.orderedQty - line.pickedQty : 0;
  const completedCount = lines.length - pending.length;
  // 棚をスキャンするまでは案内する在庫、スキャン後は選ばれた在庫を表示する
  const target = picked ?? candidates?.find((c) => !c.isExpired);
  const maxQuantity = target ? Math.min(remaining, target.availableQty) : 0;

  // 明細が変わったとき、同じ明細の残りを続けるとき、再読み込みのときに、案内する在庫を取り直す
  const guideKey = `${lineId}/${remaining}/${reloadCount}`;
  const [currentGuideKey, setCurrentGuideKey] = useState(guideKey);
  if (guideKey !== currentGuideKey) {
    setCurrentGuideKey(guideKey);
    setCandidates(null);
    setPicked(null);
    setStep('location');
    setCode('');
    setWarning('');
  }

  useEffect(() => {
    if (!lineId) return;
    const controller = new AbortController();
    fetch(`/api/shipping/${orderId}/picking?lineId=${lineId}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data: PickingCandidate[] = await res.json();
        // 取得中に別の明細へ移った場合は、古い結果を使わない
        if (!controller.signal.aborted) setCandidates(data);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError('在庫の取得に失敗しました。再読み込みを押してください');
      });
    return () => controller.abort();
  }, [orderId, lineId, remaining, reloadCount]);

  useEffect(() => {
    if (!candidates) return;
    if (step === 'quantity') quantityRef.current?.select();
    else scanRef.current?.focus();
  }, [candidates, step]);

  function handleScan() {
    const value = code.trim();
    if (!value || !candidates || !line) return;
    setCode('');
    setError('');
    setMessage('');

    if (step === 'location') {
      const result = selectByLocation(candidates, value);
      if (!result.ok) {
        setError(
          result.reason === 'NO_STOCK'
            ? `この棚に ${line.itemCode} の在庫はありません: ${value}`
            : `この棚の在庫は期限切れのため、出荷できません: ${value}`,
        );
        return;
      }
      setPicked(result.candidate);
      setWarning(result.isSuggested ? '' : '案内と異なる在庫です。間違いがなければ続けてください');
      setStep('item');
      return;
    }

    if (value !== line.barcode && value !== line.itemCode) {
      setError(`商品が違います: ${value}`);
      return;
    }
    setQuantity(String(maxQuantity));
    setStep('quantity');
  }

  async function handlePick() {
    if (!line || !picked || isLoading) return;
    const pickedQty = Number(quantity);
    if (!Number.isInteger(pickedQty) || pickedQty < 1 || pickedQty > maxQuantity) {
      setError(`数量は1〜${maxQuantity}で入力してください`);
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      const res = await fetch(`/api/shipping/${orderId}/picking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineId: line.id, pickedQty, inventoryId: picked.inventoryId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // 他の作業で状況が変わっている場合があるため、最新の状態からやり直す
        await reload();
        setError(data?.error ?? 'ピッキングに失敗しました');
        return;
      }
      setLines((prev) => prev.map(
        (l) => (l.id === line.id ? { ...l, pickedQty: data.pickedQty } : l),
      ));
      setMessage(`${line.itemName} を ${pickedQty} ${line.unit} ピッキングしました`);
    } catch {
      setError('通信に失敗しました。再読み込みを押して、結果を確認してください');
    } finally {
      setIsLoading(false);
    }
  }

  async function reload() {
    setError('');
    setMessage('');
    const res = await fetch(`/api/shipping/${orderId}`).catch(() => null);
    if (res?.ok) {
      const order: { lines: { id: string; picked_qty: number }[] } = await res.json();
      const quantities = new Map(order.lines.map((l) => [l.id, l.picked_qty]));
      setLines((prev) => prev.map((l) => ({ ...l, pickedQty: quantities.get(l.id) ?? l.pickedQty })));
    }
    setReloadCount((n) => n + 1);
  }

  function handleSkip() {
    if (!line) return;
    setError('');
    setMessage('');
    setSkippedIds((prev) => [...prev.filter((id) => id !== line.id), line.id]);
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-base font-medium text-gray-700">
          進捗: {completedCount} / {lines.length} 明細
        </p>
        <div className="mt-1 h-3 rounded-full bg-gray-200">
          <div
            className="h-3 rounded-full bg-green-600"
            style={{ width: `${(completedCount / lines.length) * 100}%` }}
          />
        </div>
      </div>

      {message && (
        <p role="status" className="rounded-md bg-green-50 px-3 py-3 text-base text-green-800">{message}</p>
      )}

      {!line ? (
        <div className="space-y-4">
          <p className="rounded-xl bg-white p-6 text-center text-lg font-semibold text-gray-900">
            全明細のピッキングが完了しました
          </p>
          <Link href={`/shipping/${orderId}/inspect`} className="block">
            <Button className={buttonClass}>出荷検品へ進む</Button>
          </Link>
          <Link href="/handy/pick" className="block">
            <Button variant="secondary" className={buttonClass}>一覧に戻る</Button>
          </Link>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-[5rem_1fr] gap-y-2 rounded-xl border-2 border-blue-300 bg-white p-4 text-lg">
            <dt className="text-gray-500">場所</dt>
            <dd className="font-mono text-2xl font-bold">
              {candidates ? (target?.locationCode ?? '在庫なし') : '確認中...'}
            </dd>
            <dt className="text-gray-500">商品</dt>
            <dd>
              <span className="block font-mono text-base">{line.itemCode}</span>
              {line.itemName}
            </dd>
            {target?.lotNumber && (
              <>
                <dt className="text-gray-500">ロット</dt>
                <dd className="font-mono">{target.lotNumber}</dd>
              </>
            )}
            {target?.expiryDate && (
              <>
                <dt className="text-gray-500">期限</dt>
                <dd>{target.expiryDate}</dd>
              </>
            )}
            <dt className="text-gray-500">数量</dt>
            <dd className="font-bold">
              {target ? maxQuantity : remaining} {line.unit}
              {target && maxQuantity < remaining && (
                <span className="ml-2 text-base font-normal text-gray-500">（残り {remaining}）</span>
              )}
            </dd>
          </dl>

          {warning && (
            <p className="rounded-md bg-yellow-50 px-3 py-3 text-base text-yellow-800">{warning}</p>
          )}
          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-3 text-base text-red-700">{error}</p>
          )}

          {candidates && target && step !== 'quantity' && (
            <div className="space-y-3">
              <Input
                ref={scanRef}
                id="scan-code"
                label={step === 'location' ? '① 棚をスキャン' : '② 商品をスキャン'}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  // 日本語入力の変換確定のEnterは無視する
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleScan();
                }}
                autoComplete="off"
                className={inputClass}
              />
              <Button className={buttonClass} onClick={handleScan}>確認</Button>
            </div>
          )}
          {step === 'quantity' && (
            <div className="space-y-3">
              <Input
                ref={quantityRef}
                id="pick-quantity"
                label="③ 数量を確認"
                type="number"
                inputMode="numeric"
                min={1}
                max={maxQuantity}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handlePick();
                }}
                className={inputClass}
              />
              <Button className={buttonClass} onClick={handlePick} isLoading={isLoading}>確定</Button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              className={buttonClass}
              onClick={handleSkip}
              disabled={isLoading || pending.length < 2}
            >
              スキップ
            </Button>
            <Button variant="secondary" className={buttonClass} onClick={reload} disabled={isLoading}>
              再読み込み
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
