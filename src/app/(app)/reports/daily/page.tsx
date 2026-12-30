import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { DailyReportQuerySchema } from '@/lib/schemas';
import { getTokyoDate } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import type { DailySection } from '@/lib/utils/reports';
import {
  getReportParams, ReportError, ReportFrame, toDateDownloads,
} from '@/components/reports/report-frame';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入出荷日報' };

export default async function DailyReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const query = DailyReportQuerySchema.safeParse(await getReportParams(searchParams));
  const today = getTokyoDate();
  const date = query.data?.date;

  return (
    <ReportFrame
      path="/reports/daily"
      conditions={(
        <Input id="report-date" name="date" label="日付" type="date" defaultValue={date ?? today} max={today} required />
      )}
      downloads={date ? toDateDownloads(date) : []}
    >
      {date
        ? <DailyReportView warehouseId={warehouseId} date={date} />
        : <ReportError>日付には、今日までの日付を指定してください</ReportError>}
    </ReportFrame>
  );
}

async function DailyReportView({ warehouseId, date }: { warehouseId: string; date: string }) {
  const { getDailyReport } = await import('@/lib/reports');
  const { receiving, shipping } = await getDailyReport(warehouseId, date);
  return (
    <>
      <SectionCard label="入荷" partnerLabel="仕入先" section={receiving} emptyText="この日に完了した入荷はありません" />
      <SectionCard label="出荷" partnerLabel="出荷先" section={shipping} emptyText="この日に確定した出荷はありません" />
    </>
  );
}

function SectionCard({
  label, partnerLabel, section, emptyText,
}: {
  label: string;
  partnerLabel: string;
  section: DailySection;
  emptyText: string;
}) {
  const { orders, itemCount, quantity } = section;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-baseline justify-between gap-3">
        <CardTitle>{label}実績</CardTitle>
        <p className="text-sm text-gray-600">
          {orders.length.toLocaleString('ja-JP')}件 / {itemCount.toLocaleString('ja-JP')}品目 / 数量 {quantity.toLocaleString('ja-JP')}
        </p>
      </CardHeader>
      <Table>
        <Thead>
          <Tr>
            <Th>{label}番号</Th>
            <Th>{partnerLabel}</Th>
            <Th className="text-right">品目数</Th>
            <Th className="text-right">数量</Th>
          </Tr>
        </Thead>
        <Tbody>
          {orders.length === 0 && (
            <Tr><Td colSpan={4} className="text-center text-gray-400 py-8">{emptyText}</Td></Tr>
          )}
          {orders.map((order) => (
            <Tr key={order.orderNumber}>
              <Td className="font-medium">{order.orderNumber}</Td>
              <Td>{order.partnerName ?? '-'}</Td>
              <Td className="text-right">{order.itemCount.toLocaleString('ja-JP')}</Td>
              <Td className="text-right">{order.quantity.toLocaleString('ja-JP')}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </Card>
  );
}
