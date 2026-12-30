import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getInspectionOrder } from '@/lib/receiving';
import { hasRole } from '@/lib/utils/role';
import { ReceivingInspectForm } from '@/components/receiving/inspect-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷検品' };

export default async function ReceivingInspectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const order = await getInspectionOrder(id, session.user.warehouseId);
  if (!order) notFound();
  if (
    !['pending', 'in_progress'].includes(order.status) ||
    !hasRole(session.user.role, 'operator')
  ) {
    redirect(`/receiving/${id}`);
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <Link href={`/receiving/${id}`} className="text-sm text-blue-600 hover:underline">
          ← 入荷詳細へ
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">入荷検品: {order.orderNumber}</h1>
        <p className="text-sm text-gray-500">
          仕入先: {order.supplierName ?? '-'}　予定日: {order.expectedDate ?? '-'}
        </p>
      </div>
      <ReceivingInspectForm orderId={id} lines={order.lines} doneHref={`/receiving/${id}`} />
    </div>
  );
}
