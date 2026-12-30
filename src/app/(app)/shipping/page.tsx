import Link from 'next/link';
import { auth } from '@/lib/auth';
import {
  getNextShippingSort, parsePage, parseShippingSort,
  type SearchParams, type ShippingSort, type ShippingSortKey,
} from '@/lib/utils/list';
import { hasRole } from '@/lib/utils/role';
import { OrderLimitNotice } from '@/components/shipping/order-limit-notice';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { ShippingStatusBadge, Badge } from '@/components/ui/badge';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '出荷管理' };

function PriorityBadge({ priority }: { priority: number }) {
  if (priority >= 8) return <Badge variant="danger">緊急</Badge>;
  if (priority >= 6) return <Badge variant="warning">高</Badge>;
  return <Badge variant="default">通常</Badge>;
}

function SortableTh({
  sortKey, current, children,
}: {
  sortKey: ShippingSortKey;
  current: ShippingSort;
  children: string;
}) {
  const isActive = current.sort === sortKey;
  const isAscending = current.order === 'asc';
  const ariaSort = isAscending ? 'ascending' : 'descending';
  const mark = isAscending ? '▲' : '▼';
  return (
    <Th aria-sort={isActive ? ariaSort : 'none'}>
      <Link
        href={`/shipping?${new URLSearchParams({ ...getNextShippingSort(current, sortKey) })}`}
        className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-blue-600 ${isActive ? 'text-blue-600' : ''}`}
      >
        {children}
        <span aria-hidden="true">{isActive ? mark : '↕'}</span>
      </Link>
    </Th>
  );
}

export default async function ShippingPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;

  const params = await searchParams;
  const sort = parseShippingSort(params);
  const { listShippingOrders } = await import('@/lib/lists');
  const { rows: orders, total, paging } = await listShippingOrders(
    session.user.warehouseId, sort, parsePage(params.page),
  );
  const canOperate = hasRole(session.user.role, 'operator');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">出荷管理</h1>
        {canOperate && (
          <Link href="/shipping/new">
            <Button size="sm">＋ 出荷指示登録</Button>
          </Link>
        )}
      </div>

      <OrderLimitNotice tenantId={session.user.tenantId} />

      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>出荷番号</Th>
              <Th>顧客</Th>
              <SortableTh sortKey="priority" current={sort}>優先度</SortableTh>
              <SortableTh sortKey="requiredDate" current={sort}>出荷期日</SortableTh>
              <Th>ステータス</Th>
              <Th>配送業者</Th>
              <Th></Th>
            </Tr>
          </Thead>
          <Tbody>
            {orders.length === 0 ? (
              <Tr>
                <Td colSpan={7} className="text-center text-gray-400 py-8">
                  出荷指示データがありません
                </Td>
              </Tr>
            ) : (
              orders.map((order) => (
                <Tr key={order.id as string}>
                  <Td className="font-medium text-blue-600">
                    <Link href={`/shipping/${order.id}`}>{order.order_number as string}</Link>
                  </Td>
                  <Td className="truncate max-w-36">{(order.customer_name as string) ?? '-'}</Td>
                  <Td><PriorityBadge priority={Number(order.priority)} /></Td>
                  <Td>
                    {order.required_date
                      ? new Date(order.required_date as string).toLocaleDateString('ja-JP')
                      : '-'}
                  </Td>
                  <Td><ShippingStatusBadge status={order.status as string} /></Td>
                  <Td className="text-gray-500 text-xs uppercase">{(order.shipping_carrier as string) ?? '-'}</Td>
                  <Td>
                    {canOperate && ['pending', 'picking'].includes(order.status as string) && (
                      <Link href={`/shipping/${order.id}/picking`}>
                        <Button variant="ghost" size="sm">ピッキング</Button>
                      </Link>
                    )}
                    {canOperate && order.status === 'packed' && (
                      <Link href={`/shipping/${order.id}/inspect`}>
                        <Button variant="ghost" size="sm">検品・出荷確定</Button>
                      </Link>
                    )}
                  </Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
        <Pagination path="/shipping" params={{ ...sort }} paging={paging} total={total} />
      </Card>
    </div>
  );
}
