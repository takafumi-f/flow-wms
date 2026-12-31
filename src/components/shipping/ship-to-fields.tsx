'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { Customer, EditableShippingOrder } from '@/lib/orders';

interface ShipToFieldsProps {
  order?: EditableShippingOrder; // 修正するときの、登録済みの内容
  customer: Customer | null; // 選択中の顧客
}

// 出荷指示の配送先の入力欄。入力した内容は、name を付けた欄から画面側で読み取る
export function ShipToFields({ order, customer }: ShipToFieldsProps) {
  const [shipTo, setShipTo] = useState({
    name: order?.shipToName ?? '',
    postal: order?.shipToPostal ?? '',
    tel: order?.shipToTel ?? '',
    address: order?.shipToAddress ?? '',
  });
  // 配送先に住所を入れた顧客。修正では、登録済みの顧客の住所が入っているとみなす
  const [filledFrom, setFilledFrom] = useState(order?.customer ?? null);
  const [noAddressId, setNoAddressId] = useState('');

  const hasNoAddress = !!customer && customer.id === noAddressId;
  // 顧客を変えたのに前の顧客の住所が残っていると、誤配送につながる
  const isPreviousAddress = !!customer && !!filledFrom?.address
    && customer.id !== filledFrom.id
    && customer.address !== filledFrom.address
    && shipTo.address === filledFrom.address;

  const update = (field: keyof typeof shipTo) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setShipTo((prev) => ({ ...prev, [field]: e.target.value }));

  function fillFromCustomer() {
    if (!customer) return;
    if (!customer.address) {
      setNoAddressId(customer.id);
      return;
    }
    const next = {
      name: customer.name,
      postal: customer.postal_code ?? '',
      tel: customer.tel ?? '',
      address: customer.address,
    };
    const fields = Object.keys(next) as (keyof typeof next)[];
    const isOverwriting = fields.some((f) => shipTo[f]) && fields.some((f) => shipTo[f] !== next[f]);
    if (isOverwriting && !window.confirm([
      `入力済みの配送先を、「${customer.name}」の内容に置き換えます。`,
      '置き換える場合は［OK］、入力済みの内容を残す場合は［キャンセル］を押してください。',
    ].join('\n\n'))) return;
    setShipTo(next);
    setFilledFrom(customer);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>配送先</CardTitle>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!customer}
            title={customer ? undefined : '先に顧客を選んでください'}
            onClick={fillFromCustomer}
          >
            顧客の住所を入れる
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {hasNoAddress && (
          <p role="status" className="text-sm text-yellow-800 bg-yellow-50 rounded-md px-3 py-2">
            「{customer.name}」は、取引先マスタに住所が登録されていません。配送先を直接入力してください。
          </p>
        )}
        {isPreviousAddress && (
          <p role="status" className="text-sm text-yellow-800 bg-yellow-50 rounded-md px-3 py-2">
            配送先の住所が、前に選んでいた「{filledFrom.name}」のままです。届け先が正しいか確認してください。
          </p>
        )}
        <Input
          label="届け先の名前"
          name="shipToName"
          maxLength={255}
          autoComplete="off"
          placeholder="空欄なら、納品書には顧客の名前を印刷します"
          value={shipTo.name}
          onChange={update('name')}
        />
        <div className="grid grid-cols-2 gap-4">
          <Input
            label="郵便番号"
            name="shipToPostal"
            maxLength={10}
            autoComplete="off"
            placeholder="100-0001"
            value={shipTo.postal}
            onChange={update('postal')}
          />
          <Input
            label="電話番号"
            name="shipToTel"
            type="tel"
            maxLength={20}
            autoComplete="off"
            value={shipTo.tel}
            onChange={update('tel')}
          />
        </div>
        <Input
          label="住所"
          name="shipToAddress"
          maxLength={500}
          autoComplete="off"
          value={shipTo.address}
          onChange={update('address')}
        />
      </CardContent>
    </Card>
  );
}
