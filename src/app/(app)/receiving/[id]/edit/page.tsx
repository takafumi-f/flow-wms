import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getEditableReceivingOrder } from '@/lib/orders';
import { hasRole } from '@/lib/utils/role';
import { ReceivingOrderForm } from '@/components/receiving/order-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷予定の修正' };

export default async function EditReceivingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getEditableReceivingOrder(id, session.user.warehouseId);
  if (!order) notFound();
  // 修正できるのは、検品を始める前だけ
  if (order.status !== 'pending' || !hasRole(session.user.role, 'operator')) {
    redirect(`/receiving/${id}`);
  }

  return <ReceivingOrderForm order={order} />;
}
