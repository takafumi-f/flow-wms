import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { InventoryReportQuerySchema } from '@/lib/schemas';
import { getTokyoDate } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import { INVENTORY_PAGE_SIZE, type InventoryReport } from '@/lib/utils/reports';
import {
  getReportParams, ReportError, ReportFrame, toDateDownloads,
} from '@/components/reports/report-frame';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '在庫レポート' };

export default async function InventoryReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const query = InventoryReportQuerySchema.safeParse(await getReportParams(searchParams));
  const today = getTokyoDate();
  const date = query.data?.date;

  return (
    <ReportFrame
      path="/reports/inventory"
      conditions={(
        <Input id="report-date" name="date" label="日付" type="date" defaultValue={date ?? today} max={today} required />
      )}
      downloads={date ? toDateDownloads(date) : []}
    >
      {query.success
        ? <InventoryReportView warehouseId={warehouseId} date={query.data.date} page={query.data.page} />
        : <ReportError>日付には、今日までの日付を指定してください</ReportError>}
    </ReportFrame>
  );
}

async function InventoryReportView({
  warehouseId, date, page,
}: {
  warehouseId: string;
  date: string;
  page: number;
}) {
  const { getInventoryReport } = await import('@/lib/reports');
  const { summary, items } = await getInventoryReport(warehouseId, date);
  const offset = (page - 1) * INVENTORY_PAGE_SIZE;
  const visible = items.slice(offset, offset + INVENTORY_PAGE_SIZE);
  const last = offset + visible.length;

  return (
    <>
      <SummaryCards summary={summary} />
      {summary.expiringItemCount === null && (
        <p className="text-sm text-gray-500">
          過去の日付では、有効在庫と期限は表示しません。在庫金額と発注点は、今の設定で計算しています。
        </p>
      )}
      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>商品コード</Th>
              <Th>商品名</Th>
              <Th className="text-right">在庫数</Th>
              <Th className="text-right">有効在庫</Th>
              <Th className="text-right">単価</Th>
              <Th className="text-right">在庫金額</Th>
              <Th>注意</Th>
            </Tr>
          </Thead>
          <Tbody>
            {visible.length === 0 && (
              <Tr><Td colSpan={7} className="text-center text-gray-400 py-8">表示する在庫がありません</Td></Tr>
            )}
            {visible.map((item) => (
              <Tr key={item.code}>
                <Td className="font-medium">{item.code}</Td>
                <Td>{item.name}</Td>
                <Td className="text-right whitespace-nowrap">{item.quantity.toLocaleString('ja-JP')} {item.unit}</Td>
                <Td className="text-right">{item.availableQty?.toLocaleString('ja-JP') ?? '-'}</Td>
                <Td className="text-right whitespace-nowrap">{item.unitPrice.toLocaleString('ja-JP')}円</Td>
                <Td className="text-right whitespace-nowrap">{item.amount.toLocaleString('ja-JP')}円</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {item.warnings.length === 0 && '-'}
                    {item.warnings.map((warning) => (
                      <Badge key={warning} className="whitespace-nowrap" variant={warning === '期限切れ' ? 'danger' : 'warning'}>{warning}</Badge>
                    ))}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
        {visible.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 text-sm text-gray-600">
            <span>{offset + 1}〜{last}件 / 全{items.length.toLocaleString('ja-JP')}件</span>
            <div className="flex gap-4">
              {page > 1 && <PageLink date={date} page={page - 1}>前へ</PageLink>}
              {last < items.length && <PageLink date={date} page={page + 1}>次へ</PageLink>}
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

function SummaryCards({ summary }: { summary: InventoryReport['summary'] }) {
  const cards = [
    { label: '在庫のある品目', value: summary.itemCount, unit: '品目' },
    { label: '総在庫数', value: summary.quantity, unit: '' },
    { label: '在庫金額', value: summary.amount, unit: '円' },
    { label: '発注点以下', value: summary.lowStockItemCount, unit: '品目' },
    { label: '期限30日以内', value: summary.expiringItemCount, unit: '品目' },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      {cards.map(({ label, value, unit }) => (
        <Card key={label}>
          <CardContent>
            <p className="text-xs text-gray-500">{label}</p>
            <p className="mt-1 whitespace-nowrap text-lg font-bold text-gray-900">
              {value?.toLocaleString('ja-JP') ?? '-'}
              {value !== null && <span className="ml-1 text-sm font-normal text-gray-500">{unit}</span>}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function PageLink({ date, page, children }: { date: string; page: number; children: string }) {
  return (
    <Link href={`/reports/inventory?date=${date}&page=${page}`} className="text-blue-600 hover:underline">
      {children}
    </Link>
  );
}
