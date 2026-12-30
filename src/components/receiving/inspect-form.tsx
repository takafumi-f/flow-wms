'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { InspectionLine } from '@/lib/receiving';
import { getTokyoDate } from '@/lib/utils/date';
import {
  findLineByCode,
  getInspectionError,
  getRemainingQty,
} from '@/lib/utils/receiving-inspection';

interface ReceivingInspectFormProps {
  orderId: string;
  lines: InspectionLine[];
  doneHref: string; // 入荷完了後に移動する画面
  isHandy?: boolean;
}

interface FormState {
  lineId: string;
  lotNumber: string;
  expiryDate: string;
  locationCode: string;
  quantity: string;
}

export function ReceivingInspectForm({
  orderId,
  lines,
  doneHref,
  isHandy = false,
}: ReceivingInspectFormProps) {
  const router = useRouter();
  const scanRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [isCounting, setIsCounting] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [scanError, setScanError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // ハンディ端末は手袋でも押せる大きさにする
  const inputClass = isHandy ? 'h-14! text-lg!' : '';
  const buttonClass = isHandy ? 'h-14 w-full text-lg!' : '';

  const line = form ? lines.find((l) => l.id === form.lineId) : undefined;
  const remaining = line ? getRemainingQty(line) : 0;
  const canCompleteShort =
    lines.some((l) => l.receivedQty > 0) && lines.some((l) => getRemainingQty(l) > 0);
  const isLotDifferent =
    !!line?.lotNumber && !!form?.lotNumber.trim() && line.lotNumber !== form.lotNumber.trim();

  function selectLine(target: InspectionLine, quantity: number) {
    setForm({
      lineId: target.id,
      lotNumber: target.lotNumber ?? '',
      expiryDate: target.expiryDate ?? '',
      locationCode: target.recommendedLocation ?? '',
      quantity: String(quantity),
    });
    setSubmitError('');
    setMessage('');
  }

  function handleScan() {
    const value = code.trim();
    if (!value) return;
    setCode('');
    scanRef.current?.focus();

    const result = findLineByCode(lines, value);
    if (!result.ok) {
      setScanError(
        result.reason === 'NOT_IN_ORDER'
          ? `この入荷予定にない商品です: ${value}`
          : `検品が完了している商品です: ${value}`,
      );
      return;
    }

    if (!isCounting) {
      setScanError('');
      selectLine(result.line, getRemainingQty(result.line));
      return;
    }

    // 加算モード: 同じ商品を続けてスキャンした場合は、入力済みの内容を残して数量だけ増やす
    if (form?.lineId !== result.line.id) {
      setScanError('');
      selectLine(result.line, 1);
      return;
    }
    const next = Number(form.quantity) + 1;
    if (next > remaining) {
      setScanError(`残数（${remaining}）を超えています: ${value}`);
      return;
    }
    setScanError('');
    setForm({ ...form, quantity: String(next) });
  }

  async function handleSubmit() {
    if (!form || !line) return;
    const lotNumber = form.lotNumber.trim() || null;
    const expiryDate = form.expiryDate || null;
    const locationCode = form.locationCode.trim();
    const quantity = Number(form.quantity);

    const inputError = getInspectionError(
      { lotManaged: line.lotManaged, expiryManaged: line.expiryManaged, remainingQty: remaining },
      { quantity, lotNumber, expiryDate },
    ) ?? (locationCode ? null : '格納先の棚コードを入力してください');
    if (inputError) {
      setSubmitError(inputError);
      return;
    }
    if (
      expiryDate && expiryDate < getTokyoDate() &&
      !window.confirm('期限切れの商品です。このまま登録しますか？')
    ) return;

    await post(`/api/receiving/${orderId}/inspect`, {
      lineId: line.id, scannedQty: quantity, locationCode, lotNumber, expiryDate,
    }, (data) => {
      if (data.orderStatus === 'completed') return true;
      setForm(null);
      setMessage(`${line.itemName} を ${quantity} ${line.unit}、${locationCode} に格納しました`);
      scanRef.current?.focus();
      return false;
    });
  }

  async function handleCompleteShort() {
    const shortage = lines.filter((l) => getRemainingQty(l) > 0).length;
    if (!window.confirm(`${shortage}件の商品が予定数に足りません。不足のまま入荷完了にしますか？`)) return;
    await post(`/api/receiving/${orderId}/complete`, null, () => true);
  }

  // onSuccess が true を返した場合は、入荷完了として次の画面へ移動する
  async function post(
    url: string,
    body: object | null,
    onSuccess: (data: { orderStatus?: string }) => boolean,
  ) {
    setSubmitError('');
    setMessage('');
    setIsLoading(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSubmitError(data?.error ?? '登録に失敗しました');
      } else if (onSuccess(data ?? {})) {
        // 移動先の画面が最新の内容を取得するため、ここでは refresh しない
        router.push(doneHref);
        return;
      }
      // 他の人が検品を進めている場合もあるため、失敗時も最新の状態に更新する
      router.refresh();
    } catch {
      setSubmitError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div className={isHandy ? 'space-y-3' : 'flex items-end gap-3'}>
            <div className="flex-1">
              <Input
                ref={scanRef}
                id="scan-code"
                label="バーコードまたは商品コード"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  // 日本語入力の変換確定のEnterは無視する
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleScan();
                }}
                autoFocus
                autoComplete="off"
                className={inputClass}
              />
            </div>
            <Button variant="secondary" className={buttonClass} onClick={handleScan}>確認</Button>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={isCounting}
              onChange={(e) => setIsCounting(e.target.checked)}
              className={isHandy ? 'h-6 w-6' : ''}
            />
            1スキャン＝1点で数量を加算する
          </label>
          {scanError && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{scanError}</p>
          )}
          {message && (
            <p role="status" className="text-sm text-green-700 bg-green-50 rounded-md px-3 py-2">{message}</p>
          )}
        </CardContent>
      </Card>

      {form && line && remaining > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{line.itemCode} {line.itemName}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className={isHandy ? 'space-y-4' : 'grid grid-cols-2 gap-4'}>
              {/* 管理対象でない商品でも、予定に値があれば確認できるように表示する */}
              {(line.lotManaged || line.lotNumber) && (
                <Input
                  id="lot-number"
                  label={`ロット番号${line.lotManaged ? ' *' : ''}`}
                  value={form.lotNumber}
                  onChange={(e) => setForm({ ...form, lotNumber: e.target.value })}
                  maxLength={100}
                  autoComplete="off"
                  className={inputClass}
                />
              )}
              {(line.expiryManaged || line.expiryDate) && (
                <Input
                  id="expiry-date"
                  label={`賞味期限${line.expiryManaged ? ' *' : ''}`}
                  type="date"
                  value={form.expiryDate}
                  onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                  className={inputClass}
                />
              )}
              <Input
                id="location-code"
                label={`格納先の棚コード *${line.recommendedLocation ? `（推奨: ${line.recommendedLocation}）` : ''}`}
                value={form.locationCode}
                onChange={(e) => setForm({ ...form, locationCode: e.target.value })}
                onFocus={(e) => e.target.select()}
                maxLength={50}
                autoComplete="off"
                className={inputClass}
              />
              <Input
                id="quantity"
                label={`数量 *（残り ${remaining} ${line.unit}）`}
                type="number"
                min={1}
                max={remaining}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className={inputClass}
              />
            </div>
            {isLotDifferent && (
              <p className="text-sm text-yellow-800 bg-yellow-50 rounded-md px-3 py-2">
                登録済みのロット（{line.lotNumber}）と異なります。間違いがなければ、このまま登録できます。
              </p>
            )}
            <div className="flex gap-3">
              <Button className={buttonClass} onClick={handleSubmit} isLoading={isLoading}>格納確定</Button>
              <Button
                variant="secondary"
                className={buttonClass}
                onClick={() => setForm(null)}
                disabled={isLoading}
              >
                取消
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {submitError && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{submitError}</p>
      )}

      <Card>
        <CardHeader><CardTitle>検品進捗</CardTitle></CardHeader>
        <ul className="divide-y divide-gray-200">
          {lines.map((l) => {
            const rest = getRemainingQty(l);
            return (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => {
                    setScanError('');
                    selectLine(l, isCounting ? 1 : rest);
                  }}
                  disabled={rest === 0 || isLoading}
                  className={`flex w-full items-center gap-4 px-6 py-3 text-left enabled:hover:bg-gray-50 ${
                    form?.lineId === l.id ? 'bg-blue-50' : ''
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs text-gray-500">{l.itemCode}</span>
                    <span className="block text-sm">{l.itemName}</span>
                  </span>
                  <span className="text-right text-sm">
                    {l.receivedQty} / {l.orderedQty} {l.unit}
                    <span className="block text-xs text-gray-500">残り {rest}</span>
                  </span>
                  {rest === 0
                    ? <Badge variant="success">完了</Badge>
                    : l.receivedQty > 0
                      ? <Badge variant="info">検品中</Badge>
                      : <Badge variant="outline">未実施</Badge>}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      {canCompleteShort && (
        <Button
          variant="secondary"
          className={buttonClass}
          onClick={handleCompleteShort}
          disabled={isLoading}
        >
          不足のまま入荷完了
        </Button>
      )}
    </div>
  );
}
