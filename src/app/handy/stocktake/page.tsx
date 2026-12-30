import { auth } from '@/lib/auth';
import { getStocktakes } from '@/lib/stocktake';
import { HandyHeader } from '@/components/handy/handy-header';
import { HandyOrderList } from '@/components/handy/handy-order-list';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '棚卸（ハンディ）' };

export default async function HandyStocktakePage() {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const stocktakes = await getStocktakes(session.user.warehouseId, { isOpenOnly: true });

  return (
    <>
      <HandyHeader title="棚卸" backHref="/handy" backLabel="メニュー" />
      <HandyOrderList
        emptyMessage="実施中の棚卸はありません。PC画面で開始してください"
        orders={stocktakes.map((st) => ({
          id: st.id,
          href: `/handy/stocktake/${st.id}`,
          title: st.name,
          subtitle: `棚卸日 ${st.targetDate}`,
          progress: `カウント済み ${st.counted} / ${st.total}`,
        }))}
      />
    </>
  );
}
