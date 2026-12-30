import Link from 'next/link';
import { auth } from '@/lib/auth';
import { getStocktakes } from '@/lib/stocktake';
import { getTokyoDate } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import { Card } from '@/components/ui/card';
import { StocktakeStatusBadge } from '@/components/ui/badge';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { StocktakeCreateForm } from '@/components/stocktake/create-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '棚卸' };

export default async function StocktakePage() {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;

  const { default: sql } = await import('@/lib/db');
  const [stocktakes, zones] = await Promise.all([
    getStocktakes(warehouseId),
    sql<{ zone: string }[]>`
      SELECT DISTINCT zone FROM locations
      WHERE warehouse_id = ${warehouseId} AND zone IS NOT NULL
      ORDER BY zone
    `,
  ]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">棚卸</h1>

      {hasRole(session.user.role, 'operator') && (
        <StocktakeCreateForm zones={zones.map((z) => z.zone)} today={getTokyoDate()} />
      )}

      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>名称</Th>
              <Th>棚卸日</Th>
              <Th className="text-right">進捗</Th>
              <Th className="text-right">差異</Th>
              <Th>状態</Th>
            </Tr>
          </Thead>
          <Tbody>
            {stocktakes.length === 0 ? (
              <Tr>
                <Td colSpan={5} className="text-center text-gray-400 py-8">棚卸の記録がありません</Td>
              </Tr>
            ) : (
              stocktakes.map((st) => (
                <Tr key={st.id}>
                  <Td className="font-medium text-blue-600">
                    <Link href={`/inventory/stocktake/${st.id}`}>{st.name}</Link>
                  </Td>
                  <Td>{st.targetDate}</Td>
                  <Td className="text-right">{st.counted} / {st.total}</Td>
                  <Td className="text-right">{st.differences}件</Td>
                  <Td><StocktakeStatusBadge status={st.status} /></Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Card>
    </div>
  );
}
