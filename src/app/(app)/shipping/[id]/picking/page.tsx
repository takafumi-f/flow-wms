import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';
import { isUuid } from '@/lib/utils/uuid';
import { PickingForm } from '@/components/shipping/picking-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ピッキング' };

async function hasOrder(id: string, warehouseId: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const { default: sql } = await import('@/lib/db');
  const [order] = await sql`
    SELECT id FROM shipping_orders WHERE id = ${id} AND warehouse_id = ${warehouseId}
  `;
  return Boolean(order);
}

export default async function PickingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  if (!(await hasOrder(id, session.user.warehouseId))) notFound();
  if (!hasRole(session.user.role, 'operator')) redirect(`/shipping/${id}`);

  return <PickingForm orderId={id} />;
}
