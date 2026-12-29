'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import {
  applyScan,
  isInspectionComplete,
  type InspectedQtyMap,
  type InspectionLine,
} from '@/lib/utils/shipping-inspection';

export interface InspectFormLine extends InspectionLine {
  itemName: string;
  unit: string;
}

interface InspectFormProps {
  orderId: string;
  lines: InspectFormLine[];
  defaultCarrier: string | null;
  defaultTrackingNumber: string | null;
}

export function InspectForm({
  orderId,
  lines,
  defaultCarrier,
  defaultTrackingNumber,
}: InspectFormProps) {
  const router = useRouter();
  const scanRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [inspected, setInspected] = useState<InspectedQtyMap>({});
  const [lastLineId, setLastLineId] = useState<string | null>(null);
  const [carrier, setCarrier] = useState(defaultCarrier ?? '');
  const [trackingNumber, setTrackingNumber] = useState(defaultTrackingNumber ?? '');
  const [scanError, setScanError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const isComplete = isInspectionComplete(lines, inspected);

  function handleScan() {
    const value = code.trim();
    if (!value) return;

    const result = applyScan(lines, inspected, value);
    if (result.ok) {
      setInspected(result.inspected);
      setLastLineId(result.lineId);
      setScanError('');
    } else {
      setScanError(
        result.reason === 'NOT_IN_ORDER'
          ? `この出荷指示にない商品です: ${value}`
          : `出荷数を超えています: ${value}`,
      );
    }
    setCode('');
    scanRef.current?.focus();
  }

  async function handleShip() {
    setSubmitError('');
    setIsLoading(true);
    try {
      const res = await fetch(`/api/shipping/${orderId}/ship`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shippingCarrier: carrier || null,
          trackingNumber: trackingNumber.trim() || null,
          lines: lines.map((l) => ({ lineId: l.id, inspectedQty: inspected[l.id] ?? 0 })),
        }),
      });
      if (res.ok) {
        router.push(`/shipping/${orderId}`);
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => null);
      setSubmitError(data?.error ?? '出荷確定に失敗しました');
    } catch {
      setSubmitError('通信に失敗しました。もう一度お試しください');
    }
    setIsLoading(false);
  }

  return (
    <>
      <Card>
        <CardHeader><CardTitle>バーコードスキャン</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <Input
                ref={scanRef}
                id="scan-code"
                label="バーコードまたは商品コード（1スキャン＝1点）"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  // 日本語入力の変換確定のEnterは無視する
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleScan();
                }}
                autoFocus
                autoComplete="off"
              />
            </div>
            <Button variant="secondary" onClick={handleScan}>確認</Button>
          </div>
          {scanError && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{scanError}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>検品リスト</CardTitle></CardHeader>
        <Table>
          <Thead>
            <Tr>
              <Th>商品</Th>
              <Th className="text-right">出荷数</Th>
              <Th className="text-right">検品済</Th>
              <Th>状態</Th>
            </Tr>
          </Thead>
          <Tbody>
            {lines.map((line) => {
              const qty = inspected[line.id] ?? 0;
              return (
                <Tr key={line.id} className={lastLineId === line.id ? 'bg-blue-50' : ''}>
                  <Td>
                    <p className="font-mono text-xs">{line.itemCode}</p>
                    <p className="text-sm">{line.itemName}</p>
                  </Td>
                  <Td className="text-right">{line.orderedQty} {line.unit}</Td>
                  <Td className="text-right">{qty} {line.unit}</Td>
                  <Td>
                    {qty === line.orderedQty
                      ? <Badge variant="success">完了</Badge>
                      : <Badge variant="outline">未完了</Badge>}
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      </Card>

      <Card>
        <CardHeader><CardTitle>配送情報</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Select
              id="shipping-carrier"
              label="配送業者"
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              options={[
                { value: '', label: '未設定' },
                { value: 'yamato', label: 'ヤマト運輸' },
                { value: 'sagawa', label: '佐川急便' },
                { value: 'japanpost', label: '日本郵便' },
              ]}
            />
            <Input
              id="tracking-number"
              label="追跡番号"
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
              maxLength={100}
            />
          </div>
          {submitError && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{submitError}</p>
          )}
          <div className="flex items-center gap-3">
            <Button onClick={handleShip} isLoading={isLoading} disabled={!isComplete || isLoading}>
              出荷確定
            </Button>
            {!isComplete && (
              <p className="text-sm text-gray-500">全商品の検品が終わると確定できます</p>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
