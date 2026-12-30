import Link from 'next/link';
import { auth } from '@/lib/auth';
import { RECEIVING_COLUMNS } from '@/lib/utils/csv-import';
import { formatTokyoDate } from '@/lib/utils/date';
import { parsePage, type SearchParams } from '@/lib/utils/list';
import { hasRole } from '@/lib/utils/role';
import { Card } from '@/components/ui/card';
import { CsvImport } from '@/components/ui/csv-import';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { ReceivingStatusBadge } from '@/components/ui/badge';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷管理' };

export default async function ReceivingPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const { listReceivingOrders } = await import('@/lib/lists');
  const { rows: orders, total, paging } = await listReceivingOrders(
    session.user.warehouseId, parsePage((await searchParams).page),
  );
  const canOperate = hasRole(session.user.role, 'operator');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">入荷管理</h1>
        {canOperate && (
          <Link href="/receiving/new">
            <Button size="sm">＋ 新規入荷予定登録</Button>
          </Link>
        )}
      </div>
      {canOperate && (
        <CsvImport
          title="入荷予定のCSV取込"
          endpoint="/api/receiving/import"
          templateName="receiving.csv"
          columns={RECEIVING_COLUMNS.map(({ header, hint, isRequired }) => ({ header, hint, isRequired }))}
          unit="件の入荷予定"
        />
      )}

      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>入荷番号</Th>
              <Th>仕入先</Th>
              <Th>予定日</Th>
              <Th>ステータス</Th>
              <Th>登録日</Th>
              <Th></Th>
            </Tr>
          </Thead>
          <Tbody>
            {orders.length === 0 ? (
              <Tr>
                <Td colSpan={6} className="text-center text-gray-400 py-8">
                  入荷予定データがありません
                </Td>
              </Tr>
            ) : (
              orders.map((order) => (
                <Tr key={order.id as string}>
                  <Td className="font-medium text-blue-600">
                    <Link href={`/receiving/${order.id}`}>{order.order_number as string}</Link>
                  </Td>
                  <Td>{(order.supplier_name as string) ?? '-'}</Td>
                  <Td>
                    {order.expected_date
                      ? new Date(order.expected_date as string).toLocaleDateString('ja-JP')
                      : '-'}
                  </Td>
                  <Td>
                    <ReceivingStatusBadge status={order.status as string} />
                  </Td>
                  <Td className="text-gray-500 text-xs">
                    {formatTokyoDate(new Date(order.created_at as string))}
                  </Td>
                  <Td>
                    {canOperate && ['pending', 'in_progress'].includes(order.status as string) && (
                      <Link href={`/receiving/${order.id}/inspect`}>
                        <Button variant="ghost" size="sm">検品</Button>
                      </Link>
                    )}
                  </Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
        <Pagination path="/receiving" paging={paging} total={total} />
      </Card>
    </div>
  );
}
