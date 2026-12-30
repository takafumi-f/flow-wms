import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';
import { isUuid } from '@/lib/utils/uuid';
import { Card, CardContent } from '@/components/ui/card';
import { ShippingStatusBadge } from '@/components/ui/badge';
import { InspectForm, type InspectFormLine } from '@/components/shipping/inspect-form';
import type { ShippingStatus } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '出荷検品' };

interface OrderRow {
  order_number: string;
  status: ShippingStatus;
  customer_name: string | null;
  shipping_carrier: string | null;
  tracking_number: string | null;
}

async function getOrder(id: string, warehouseId: string) {
  if (!isUuid(id)) return null;
  const { default: sql } = await import('@/lib/db');
  const [order] = await sql<OrderRow[]>`
    SELECT so.*, p.name AS customer_name
    FROM shipping_orders so
    LEFT JOIN partners p ON p.id = so.customer_id
    WHERE so.id = ${id} AND so.warehouse_id = ${warehouseId}
  `;
  if (!order) return null;

  const lines = await sql<InspectFormLine[]>`
    SELECT sol.id, i.code AS "itemCode", i.name AS "itemName", i.unit, i.barcode,
           sol.ordered_qty AS "orderedQty"
    FROM shipping_order_lines sol
    JOIN items i ON i.id = sol.item_id
    WHERE sol.shipping_order_id = ${id}
    ORDER BY sol.created_at, sol.id
  `;

  return { ...order, lines };
}

export default async function ShippingInspectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getOrder(id, session.user.warehouseId);
  if (!order) notFound();
  if (!hasRole(session.user.role, 'operator')) redirect(`/shipping/${id}`);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <Link href={`/shipping/${id}`} className="text-sm text-blue-600 hover:underline">
            ← 出荷詳細へ
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-gray-900">
            出荷検品: {order.order_number}
          </h1>
          <p className="text-sm text-gray-500">顧客: {order.customer_name ?? '-'}</p>
        </div>
        <ShippingStatusBadge status={order.status} />
      </div>

      {order.status === 'packed' ? (
        <InspectForm
          orderId={id}
          lines={order.lines.map((line) => ({ ...line }))}
          defaultCarrier={order.shipping_carrier}
          defaultTrackingNumber={order.tracking_number}
        />
      ) : (
        <Card>
          <CardContent>
            <p className="text-sm text-gray-600">
              {['pending', 'picking'].includes(order.status)
                ? 'ピッキングが完了すると検品できます。'
                : 'この出荷指示は出荷済みまたはキャンセル済みのため、検品できません。'}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
