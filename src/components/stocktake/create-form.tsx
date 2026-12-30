'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';

interface StocktakeCreateFormProps {
  zones: string[];
  today: string;
}

export function StocktakeCreateForm({ zones, today }: StocktakeCreateFormProps) {
  const router = useRouter();
  const [zone, setZone] = useState('');
  const [targetDate, setTargetDate] = useState(today);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate() {
    setError('');
    setIsLoading(true);
    try {
      const res = await fetch('/api/stocktakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zone: zone || null, targetDate }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        router.push(`/inventory/stocktake/${data.id}`);
        return;
      }
      setError(data?.error ?? '棚卸を開始できませんでした');
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    }
    setIsLoading(false);
  }

  return (
    <Card>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-48">
            <Select
              id="stocktake-zone"
              label="対象"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              options={[
                { value: '', label: '全ゾーン' },
                ...zones.map((z) => ({ value: z, label: `${z} ゾーン` })),
              ]}
            />
          </div>
          <div className="w-48">
            <Input
              id="stocktake-date"
              label="棚卸日"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
          <Button onClick={handleCreate} isLoading={isLoading} disabled={!targetDate || isLoading}>
            棚卸を開始
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
        )}
      </CardContent>
    </Card>
  );
}
