import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getEditableShippingOrder } from '@/lib/orders';
import { hasRole } from '@/lib/utils/role';
import { ShippingOrderForm } from '@/components/shipping/order-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '出荷指示の修正' };

export default async function EditShippingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getEditableShippingOrder(id, session.user.warehouseId);
  if (!order) notFound();
  // 修正できるのは、ピッキングを始める前だけ
  if (order.status !== 'pending' || !hasRole(session.user.role, 'operator')) {
    redirect(`/shipping/${id}`);
  }

  return <ShippingOrderForm order={order} />;
}
