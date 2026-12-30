import { auth } from '@/lib/auth';
import { HandyHeader } from '@/components/handy/handy-header';
import { HandyOrderList } from '@/components/handy/handy-order-list';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ピッキング（ハンディ）' };

interface ShippingRow {
  id: string;
  order_number: string;
  ship_to: string | null;
  required_date: string | null;
  priority: number;
  total: number;
  completed: number;
}

export default async function HandyPickPage() {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;

  const { default: sql } = await import('@/lib/db');
  const orders = await sql<ShippingRow[]>`
    SELECT so.id, so.order_number, COALESCE(so.ship_to_name, p.name) AS ship_to,
           to_char(so.required_date, 'YYYY-MM-DD') AS required_date, so.priority,
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE sol.status = 'completed')::int AS completed
    FROM shipping_orders so
    JOIN shipping_order_lines sol ON sol.shipping_order_id = so.id
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.warehouse_id = ${warehouseId} AND so.status IN ('pending', 'picking')
    GROUP BY so.id, p.name
    ORDER BY so.priority DESC, so.required_date NULLS LAST, so.order_number
    LIMIT 50
  `;

  return (
    <>
      <HandyHeader title="ピッキング" backHref="/handy" backLabel="メニュー" />
      <HandyOrderList
        emptyMessage="ピッキングする出荷指示はありません"
        orders={orders.map((o) => ({
          id: o.id,
          href: `/handy/pick/${o.id}`,
          title: o.order_number,
          subtitle: `${o.ship_to ?? '出荷先未設定'}　${o.required_date ?? '期日なし'}`,
          progress: `優先度 ${o.priority}　明細 ${o.completed} / ${o.total}`,
        }))}
      />
    </>
  );
}
