import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getStocktake } from '@/lib/stocktake';
import { hasRole } from '@/lib/utils/role';
import { StocktakeStatusBadge } from '@/components/ui/badge';
import { CountList } from '@/components/stocktake/count-list';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '棚卸' };

export default async function StocktakeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const stocktake = await getStocktake(id, session.user.warehouseId);
  if (!stocktake) notFound();
  const isOpen = stocktake.status === 'in_progress';

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <Link href="/inventory/stocktake" className="text-sm text-blue-600 hover:underline">
          ← 棚卸一覧へ
        </Link>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-xl font-semibold text-gray-900">{stocktake.name}</h1>
          <StocktakeStatusBadge status={stocktake.status} />
        </div>
      </div>
      <CountList
        stocktakeId={id}
        initialLines={stocktake.lines}
        canCount={isOpen && hasRole(session.user.role, 'operator')}
        canFinish={isOpen && hasRole(session.user.role, 'manager')}
      />
    </div>
  );
}
