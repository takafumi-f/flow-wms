import Link from 'next/link';
import { auth } from '@/lib/auth';
import { parsePage, type SearchParams } from '@/lib/utils/list';
import { hasRole } from '@/lib/utils/role';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '在庫管理' };

export default async function InventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const { listInventorySummary } = await import('@/lib/lists');
  const { rows: inventory, total, paging } = await listInventorySummary(
    session.user.warehouseId, parsePage((await searchParams).page),
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">在庫管理</h1>
        {hasRole(session.user.role, 'operator') && (
          <Link href="/inventory/move">
            <Button variant="secondary" size="sm">在庫移動</Button>
          </Link>
        )}
      </div>

      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>商品コード</Th>
              <Th>商品名</Th>
              <Th className="text-right">実在庫数</Th>
              <Th className="text-right">引当数</Th>
              <Th className="text-right">有効在庫</Th>
              <Th className="text-right">ロケーション数</Th>
              <Th>アラート</Th>
            </Tr>
          </Thead>
          <Tbody>
            {inventory.length === 0 ? (
              <Tr>
                <Td colSpan={7} className="text-center text-gray-400 py-8">
                  在庫データがありません
                </Td>
              </Tr>
            ) : (
              inventory.map((row) => {
                const isLowStock =
                  row.reorder_point !== null &&
                  Number(row.total_qty) <= Number(row.reorder_point);
                return (
                  <Tr key={row.item_id as string}>
                    <Td className="font-mono text-xs">{row.item_code as string}</Td>
                    <Td>{row.item_name as string}</Td>
                    <Td className="text-right">
                      {Number(row.total_qty).toLocaleString()} {row.unit as string}
                    </Td>
                    <Td className="text-right text-gray-500">
                      {Number(row.reserved_qty).toLocaleString()}
                    </Td>
                    <Td className="text-right font-medium">
                      {Number(row.available_qty).toLocaleString()}
                    </Td>
                    <Td className="text-right">{Number(row.location_count)}</Td>
                    <Td>
                      {isLowStock && (
                        <Badge variant="danger">低在庫</Badge>
                      )}
                    </Td>
                  </Tr>
                );
              })
            )}
          </Tbody>
        </Table>
        <Pagination path="/inventory" paging={paging} total={total} />
      </Card>
    </div>
  );
}
