import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getBillingUsage } from '@/lib/billing';
import { buildBillingLines, getBillingPeriod } from '@/lib/utils/billing';
import { getTokyoDate } from '@/lib/utils/date';
import { hasRole } from '@/lib/utils/role';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '請求明細' };

function formatYen(amount: number): string {
  return `${amount.toLocaleString('ja-JP')}円`;
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const session = await auth();
  const warehouseId = session?.user?.warehouseId;
  if (!warehouseId) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const today = getTokyoDate();
  const currentMonth = today.slice(0, 7);
  const { month: monthParam } = await searchParams;
  const requested = typeof monthParam === 'string' && /^\d{4}-\d{2}$/.test(monthParam)
    ? monthParam
    : currentMonth;
  const [year, month] = requested.split('-').map(Number);
  const period = getBillingPeriod(year, month, today);

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">請求明細</h1>
      <form method="get" className="flex items-end gap-3">
        <Input
          id="billing-month"
          name="month"
          label="対象月"
          type="month"
          defaultValue={requested}
          max={currentMonth}
          required
        />
        <Button type="submit" variant="secondary">表示</Button>
      </form>
      {period ? (
        <BillingTable tenantId={session.user.tenantId} warehouseId={warehouseId} period={period} />
      ) : (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
          対象月には、今月までの月を指定してください
        </p>
      )}
    </div>
  );
}

async function BillingTable({
  tenantId,
  warehouseId,
  period,
}: {
  tenantId: string;
  warehouseId: string;
  period: NonNullable<ReturnType<typeof getBillingPeriod>>;
}) {
  const { default: sql } = await import('@/lib/db');
  const [usage, [names]] = await Promise.all([
    getBillingUsage(warehouseId, period),
    sql<{ tenant: string; warehouse: string }[]>`
      SELECT t.name AS tenant, w.name AS warehouse
      FROM warehouses w JOIN tenants t ON t.id = w.tenant_id
      WHERE w.id = ${warehouseId} AND t.id = ${tenantId}
    `,
  ]);
  const { lines, total } = buildBillingLines(usage);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            {period.year}年{period.month}月
            {period.isPartial && <Badge variant="warning">集計中（本日まで）</Badge>}
          </CardTitle>
          <p className="text-sm text-gray-500">{names?.tenant} / {names?.warehouse}</p>
        </div>
        <a
          href={`/api/billing?year=${period.year}&month=${period.month}&format=csv`}
          className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
        >
          CSV出力
        </a>
      </CardHeader>
      <Table>
        <Thead>
          <Tr>
            <Th>項目</Th>
            <Th className="text-right">数量</Th>
            <Th className="text-right">単価</Th>
            <Th className="text-right">金額</Th>
          </Tr>
        </Thead>
        <Tbody>
          {lines.map((line) => (
            <Tr key={line.label}>
              <Td>{line.label}</Td>
              <Td className="text-right">{line.quantity.toLocaleString('ja-JP')} {line.unit}</Td>
              <Td className="text-right">{formatYen(line.unitPrice)}</Td>
              <Td className="text-right">{formatYen(line.amount)}</Td>
            </Tr>
          ))}
          <Tr>
            <Td colSpan={3} className="text-right font-semibold">合計（税抜）</Td>
            <Td className="text-right font-semibold">{formatYen(total)}</Td>
          </Tr>
        </Tbody>
      </Table>
    </Card>
  );
}
