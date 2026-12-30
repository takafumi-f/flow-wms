import { auth } from '@/lib/auth';
import { HandyHeader } from '@/components/handy/handy-header';
import { HandyOrderList } from '@/components/handy/handy-order-list';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷検品（ハンディ）' };

interface ReceivingRow {
  id: string;
  order_number: string;
  supplier_name: string | null;
  expected_date: string | null;
  ordered: number;
  received: number;
}

export default async function HandyReceivePage() {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;

  const { default: sql } = await import('@/lib/db');
  const orders = await sql<ReceivingRow[]>`
    SELECT ro.id, ro.order_number, p.name AS supplier_name,
           to_char(ro.expected_date, 'YYYY-MM-DD') AS expected_date,
           SUM(rol.ordered_qty)::int AS ordered, SUM(rol.received_qty)::int AS received
    FROM receiving_orders ro
    JOIN receiving_order_lines rol ON rol.receiving_order_id = ro.id
    LEFT JOIN partners p ON p.id = ro.supplier_id
    WHERE ro.warehouse_id = ${warehouseId} AND ro.status IN ('pending', 'in_progress')
    GROUP BY ro.id, p.name
    ORDER BY ro.expected_date NULLS LAST, ro.order_number
    LIMIT 50
  `;

  return (
    <>
      <HandyHeader title="入荷検品" backHref="/handy" backLabel="メニュー" />
      <HandyOrderList
        emptyMessage="検品する入荷予定はありません"
        orders={orders.map((o) => ({
          id: o.id,
          href: `/handy/receive/${o.id}`,
          title: o.order_number,
          subtitle: `${o.supplier_name ?? '仕入先未設定'}　${o.expected_date ?? '予定日未定'}`,
          progress: `検品 ${o.received} / ${o.ordered}`,
        }))}
      />
    </>
  );
}
