import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getInspectionOrder } from '@/lib/receiving';
import { HandyHeader } from '@/components/handy/handy-header';
import { ReceivingInspectForm } from '@/components/receiving/inspect-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷検品（ハンディ）' };

export default async function HandyReceiveInspectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getInspectionOrder(id, session.user.warehouseId);
  if (!order) notFound();
  if (!['pending', 'in_progress'].includes(order.status)) redirect('/handy/receive');

  return (
    <>
      <HandyHeader title={order.orderNumber} backHref="/handy/receive" backLabel="一覧" />
      <ReceivingInspectForm orderId={id} lines={order.lines} doneHref="/handy/receive" isHandy />
    </>
  );
}
