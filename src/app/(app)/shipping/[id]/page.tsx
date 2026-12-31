import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth } from '@/lib/auth';
import { formatTokyoDateTime } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import { isUuid } from '@/lib/utils/uuid';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { ShippingStatusBadge } from '@/components/ui/badge';
import { CancelOrderButton } from '@/components/ui/cancel-order-button';
import type { ShippingCarrier, ShippingStatus } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '出荷詳細' };

const CARRIER_LABELS: Record<ShippingCarrier, string> = {
  yamato: 'ヤマト運輸',
  sagawa: '佐川急便',
  japanpost: '日本郵便',
};

interface ShippingOrderRow {
  order_number: string;
  status: ShippingStatus;
  priority: number;
  customer_name: string | null;
  required_date: Date | null;
  shipped_at: Date | null;
  shipping_carrier: ShippingCarrier | null;
  tracking_number: string | null;
  ship_to_name: string | null;
  ship_to_postal: string | null;
  ship_to_address: string | null;
  ship_to_tel: string | null;
  note: string | null;
}

interface ShippingLineRow {
  id: string;
  item_code: string;
  item_name: string;
  unit: string;
  ordered_qty: number;
  picked_qty: number;
  lot_number: string | null;
  location_code: string | null;
}

async function getOrder(id: string, warehouseId: string) {
  if (!isUuid(id)) return null;
  const { default: sql } = await import('@/lib/db');
  const [order] = await sql<ShippingOrderRow[]>`
    SELECT so.*, p.name AS customer_name
    FROM shipping_orders so
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id} AND so.warehouse_id = ${warehouseId}
  `;
  if (!order) return null;

  const lines = await sql<ShippingLineRow[]>`
    SELECT sol.*, i.code AS item_code, i.name AS item_name, i.unit, l.code AS location_code
    FROM shipping_order_lines sol
    JOIN items i ON i.id = sol.item_id
    LEFT JOIN locations l ON l.id = sol.location_id
    WHERE sol.shipping_order_id = ${id}
    ORDER BY sol.created_at, sol.id
  `;

  return { ...order, lines };
}

export default async function ShippingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getOrder(id, session.user.warehouseId);
  if (!order) notFound();
  const canOperate = hasRole(session.user.role, 'operator');
  const isPicked = ['picking', 'packed'].includes(order.status);
  // ピッキングを始めた後は、在庫を棚に戻すため、マネージャー以上に限る
  const canCancel = isPicked
    ? hasRole(session.user.role, 'manager')
    : canOperate && order.status === 'pending';

  const shipTo = [
    order.ship_to_name,
    order.ship_to_postal && `〒${order.ship_to_postal}`,
    order.ship_to_address,
    order.ship_to_tel && `TEL: ${order.ship_to_tel}`,
  ].filter(Boolean);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/shipping" className="text-sm text-blue-600 hover:underline">
            ← 出荷一覧へ
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-gray-900">
            {order.order_number}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ShippingStatusBadge status={order.status} />
          {canOperate && order.status === 'pending' && (
            <Link href={`/shipping/${id}/edit`}>
              <Button size="sm" variant="secondary">修正</Button>
            </Link>
          )}
          {canOperate && ['pending', 'picking'].includes(order.status) && (
            <PdfLink href={`/api/shipping/${id}/picking-list`}>ピッキングリスト</PdfLink>
          )}
          {['packed', 'shipped'].includes(order.status) && (
            <PdfLink href={`/api/shipping/${id}/delivery-note`}>納品書</PdfLink>
          )}
          {canOperate && ['pending', 'picking'].includes(order.status) && (
            <Link href={`/shipping/${id}/picking`}>
              <Button size="sm">ピッキングを開始</Button>
            </Link>
          )}
          {canOperate && order.status === 'packed' && (
            <Link href={`/shipping/${id}/inspect`}>
              <Button size="sm">検品・出荷確定へ</Button>
            </Link>
          )}
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>基本情報</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-gray-500">顧客</dt>
              <dd className="font-medium">{order.customer_name ?? '-'}</dd>
            </div>
            <div>
              <dt className="text-gray-500">優先度</dt>
              <dd className="font-medium">{order.priority}</dd>
            </div>
            <div>
              <dt className="text-gray-500">出荷期日</dt>
              <dd className="font-medium">
                {order.required_date ? order.required_date.toLocaleDateString('ja-JP') : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">出荷日時</dt>
              <dd className="font-medium">
                {order.shipped_at ? formatTokyoDateTime(order.shipped_at) : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">配送業者</dt>
              <dd className="font-medium">
                {order.shipping_carrier
                  ? (CARRIER_LABELS[order.shipping_carrier] ?? order.shipping_carrier)
                  : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">追跡番号</dt>
              <dd className="font-mono">{order.tracking_number ?? '-'}</dd>
            </div>
            <div>
              <dt className="text-gray-500">配送先</dt>
              <dd>
                {shipTo.length > 0 ? shipTo.map((text) => <p key={text}>{text}</p>) : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">備考</dt>
              <dd>{order.note ?? '-'}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>出荷明細</CardTitle></CardHeader>
        <Table>
          <Thead>
            <Tr>
              <Th>商品コード</Th>
              <Th>商品名</Th>
              <Th className="text-right">出荷数</Th>
              <Th className="text-right">ピッキング済</Th>
              <Th>ロット番号</Th>
              <Th>ロケーション</Th>
            </Tr>
          </Thead>
          <Tbody>
            {order.lines.length === 0 ? (
              <Tr>
                <Td colSpan={6} className="text-center text-gray-400 py-8">
                  明細がありません
                </Td>
              </Tr>
            ) : (
              order.lines.map((line) => (
                <Tr key={line.id}>
                  <Td className="font-mono text-xs">{line.item_code}</Td>
                  <Td>{line.item_name}</Td>
                  <Td className="text-right">{line.ordered_qty.toLocaleString()} {line.unit}</Td>
                  <Td className="text-right">
                    <span className={line.picked_qty >= line.ordered_qty ? 'text-green-600 font-bold' : ''}>
                      {line.picked_qty.toLocaleString()} {line.unit}
                    </span>
                  </Td>
                  <Td className="font-mono text-xs">{line.lot_number ?? '-'}</Td>
                  <Td className="font-mono text-xs">{line.location_code ?? '-'}</Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Card>

      {canCancel && (
        <CancelOrderButton
          endpoint={`/api/shipping/${id}`}
          target="出荷指示"
          orderNumber={order.order_number}
          notice={isPicked
            ? '取り出した在庫は、元の棚に戻した記録になります。商品も元の棚へ戻してください。'
            : undefined}
        />
      )}
    </div>
  );
}

function PdfLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50"
    >
      {children}
    </a>
  );
}
