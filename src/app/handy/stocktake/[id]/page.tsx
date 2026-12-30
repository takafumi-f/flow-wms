import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getStocktake } from '@/lib/stocktake';
import { HandyHeader } from '@/components/handy/handy-header';
import { CountList } from '@/components/stocktake/count-list';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '棚卸（ハンディ）' };

export default async function HandyStocktakeCountPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const stocktake = await getStocktake(id, session.user.warehouseId);
  if (!stocktake) notFound();
  if (stocktake.status !== 'in_progress') redirect('/handy/stocktake');

  return (
    <>
      <HandyHeader title={stocktake.name} backHref="/handy/stocktake" backLabel="一覧" />
      <CountList
        stocktakeId={id}
        initialLines={stocktake.lines}
        canCount
        canFinish={false}
        isHandy
      />
    </>
  );
}
