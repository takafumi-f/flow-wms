import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { OperationsReportQuerySchema } from '@/lib/schemas';
import { getTokyoDate, getTokyoDateDaysAgo } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import { DEFAULT_OPERATION_DAYS, MAX_OPERATION_DAYS, sumWorkers } from '@/lib/utils/reports';
import { OperationsChart } from '@/components/reports/operations-chart';
import { getReportParams, ReportError, ReportFrame } from '@/components/reports/report-frame';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '作業実績レポート' };

export default async function OperationsReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const query = OperationsReportQuerySchema.safeParse(await getReportParams(searchParams));
  const today = getTokyoDate();
  const { dateFrom, dateTo, userId } = query.data
    ?? { dateFrom: getTokyoDateDaysAgo(DEFAULT_OPERATION_DAYS - 1), dateTo: today };

  const { default: sql } = await import('@/lib/db');
  const users = await sql<{ value: string; label: string }[]>`
    SELECT id AS value, name AS label FROM users
    WHERE tenant_id = ${session.user.tenantId}
    ORDER BY name, id
  `;

  return (
    <ReportFrame
      path="/reports/operations"
      conditions={(
        <>
          <Input id="report-from" name="dateFrom" label="開始日" type="date" defaultValue={dateFrom} max={today} required />
          <Input id="report-to" name="dateTo" label="終了日" type="date" defaultValue={dateTo} max={today} required />
          <Select
            id="report-user" name="userId" label="作業者" defaultValue={userId ?? ''}
            options={[{ value: '', label: '全員' }, ...users]}
          />
        </>
      )}
      downloads={query.success
        ? [{ label: 'CSV出力', query: { dateFrom, dateTo, ...(userId && { userId }), format: 'csv' } }]
        : []}
    >
      {query.success
        ? <OperationsReportView warehouseId={warehouseId} query={query.data} />
        : (
          <ReportError>
            条件に誤りがあります。期間は、今日までの最長{MAX_OPERATION_DAYS}日で指定してください
          </ReportError>
        )}
    </ReportFrame>
  );
}

async function OperationsReportView({
  warehouseId, query,
}: {
  warehouseId: string;
  query: { dateFrom: string; dateTo: string; userId?: string };
}) {
  const { getOperationsReport } = await import('@/lib/reports');
  const { workers, days } = await getOperationsReport(warehouseId, query);
  const total = sumWorkers(workers);

  return (
    <>
      <Card>
        <CardHeader><CardTitle>日別の作業件数</CardTitle></CardHeader>
        <CardContent><OperationsChart days={days} /></CardContent>
      </Card>
      <Card>
        <Table>
          <Thead>
            <Tr>
              <Th>作業者</Th>
              <Th className="text-right">入荷検品 件数</Th>
              <Th className="text-right">入荷検品 数量</Th>
              <Th className="text-right">ピッキング 件数</Th>
              <Th className="text-right">ピッキング 数量</Th>
              <Th className="text-right">1時間あたりピッキング</Th>
              <Th className="text-right">作業日数</Th>
            </Tr>
          </Thead>
          <Tbody>
            {workers.length === 0 && (
              <Tr><Td colSpan={7} className="text-center text-gray-400 py-8">この期間の作業実績はありません</Td></Tr>
            )}
            {workers.map((w, i) => (
              <Tr key={i}>
                <Td className="font-medium">{w.name}</Td>
                <Td className="text-right">{w.receivingCount.toLocaleString('ja-JP')}</Td>
                <Td className="text-right">{w.receivingQty.toLocaleString('ja-JP')}</Td>
                <Td className="text-right">{w.pickingCount.toLocaleString('ja-JP')}</Td>
                <Td className="text-right">{w.pickingQty.toLocaleString('ja-JP')}</Td>
                <Td className="text-right">{w.picksPerHour === null ? '-' : `${w.picksPerHour.toFixed(1)}件`}</Td>
                <Td className="text-right">{w.workingDays}日</Td>
              </Tr>
            ))}
            {workers.length > 0 && (
              <Tr>
                <Td className="font-semibold">合計</Td>
                <Td className="text-right font-semibold">{total.receivingCount.toLocaleString('ja-JP')}</Td>
                <Td className="text-right font-semibold">{total.receivingQty.toLocaleString('ja-JP')}</Td>
                <Td className="text-right font-semibold">{total.pickingCount.toLocaleString('ja-JP')}</Td>
                <Td className="text-right font-semibold">{total.pickingQty.toLocaleString('ja-JP')}</Td>
                <Td /><Td />
              </Tr>
            )}
          </Tbody>
        </Table>
      </Card>
    </>
  );
}
