import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { isUuid } from '@/lib/utils/uuid';
import { HandyHeader } from '@/components/handy/handy-header';
import { HandyPicking, type HandyPickingLine } from '@/components/shipping/handy-picking';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ピッキング（ハンディ）' };

async function getOrder(id: string, warehouseId: string) {
  if (!isUuid(id)) return null;
  const { default: sql } = await import('@/lib/db');
  const [order] = await sql<{ order_number: string; status: string }[]>`
    SELECT order_number, status FROM shipping_orders
    WHERE id = ${id} AND warehouse_id = ${warehouseId}
  `;
  if (!order) return null;

  const lines = await sql<HandyPickingLine[]>`
    SELECT sol.id, i.code AS "itemCode", i.name AS "itemName", i.unit, i.barcode,
           sol.ordered_qty AS "orderedQty", sol.picked_qty AS "pickedQty"
    FROM shipping_order_lines sol
    JOIN items i ON i.id = sol.item_id
    WHERE sol.shipping_order_id = ${id}
    ORDER BY sol.created_at, i.code, sol.id
  `;
  return { ...order, lines: [...lines] };
}

export default async function HandyPickingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getOrder(id, session.user.warehouseId);
  if (!order) notFound();
  if (['shipped', 'cancelled'].includes(order.status)) redirect('/handy/pick');

  return (
    <>
      <HandyHeader title={order.order_number} backHref="/handy/pick" backLabel="一覧" />
      <HandyPicking orderId={id} initialLines={order.lines} />
    </>
  );
}
