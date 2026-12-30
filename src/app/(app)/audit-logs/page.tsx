import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { AuditLogQuerySchema, type AuditLogQuery } from '@/lib/schemas';
import {
  AUDIT_ACTION_LABELS, AUDIT_TARGET_LABELS, formatAuditDetails,
} from '@/lib/utils/audit';
import { formatTokyoDateTime, getTokyoDate, getTokyoDateDaysAgo } from '@/lib/utils/date';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '操作履歴' };

const DEFAULT_DAYS = 7;

const toOptions = (allLabel: string, labels: Record<string, string>) => [
  { value: '', label: allLabel },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) return null;
  if (session.user.role !== 'admin') redirect('/');
  const { tenantId } = session.user;

  // 空欄のまま検索した項目は、指定なしとして扱う
  const params: Record<string, unknown> = Object.fromEntries(
    Object.entries(await searchParams).filter(([, value]) => value !== ''),
  );
  const defaults = {
    dateFrom: getTokyoDateDaysAgo(DEFAULT_DAYS - 1),
    dateTo: getTokyoDate(),
  };
  const parsed = AuditLogQuerySchema.safeParse({ ...defaults, ...params });
  const isValid = parsed.success && parsed.data.dateFrom <= parsed.data.dateTo;
  const query = parsed.success ? parsed.data : { ...defaults, page: 1 };

  const { default: sql } = await import('@/lib/db');
  const users = await sql<{ value: string; label: string }[]>`
    SELECT id AS value, name AS label FROM users
    WHERE tenant_id = ${tenantId}
    ORDER BY name, id
  `;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">操作履歴</h1>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <Input id="audit-from" name="dateFrom" label="開始日" type="date" defaultValue={query.dateFrom} required />
        <Input id="audit-to" name="dateTo" label="終了日" type="date" defaultValue={query.dateTo} required />
        <Select
          id="audit-user" name="userId" label="利用者" defaultValue={query.userId ?? ''}
          options={[{ value: '', label: '全員' }, ...users]}
        />
        <Select
          id="audit-target" name="targetType" label="対象" defaultValue={query.targetType ?? ''}
          options={toOptions('すべて', AUDIT_TARGET_LABELS)}
        />
        <Select
          id="audit-action" name="action" label="操作" defaultValue={query.action ?? ''}
          options={toOptions('すべて', AUDIT_ACTION_LABELS)}
        />
        <Input id="audit-q" name="q" label="番号・コード" defaultValue={query.q ?? ''} maxLength={255} />
        <Button type="submit" variant="secondary">検索</Button>
      </form>
      {isValid ? (
        <AuditLogTable tenantId={tenantId} query={parsed.data} />
      ) : (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
          検索条件に誤りがあります。終了日には、開始日以降の日付を指定してください
        </p>
      )}
    </div>
  );
}

async function AuditLogTable({ tenantId, query }: { tenantId: string; query: AuditLogQuery }) {
  const { AUDIT_PAGE_SIZE, searchAuditLogs } = await import('@/lib/audit');
  const { logs, total } = await searchAuditLogs(tenantId, query);
  const first = (query.page - 1) * AUDIT_PAGE_SIZE + 1;
  const last = first + logs.length - 1;

  return (
    <Card>
      <Table>
        <Thead>
          <Tr>
            <Th>日時</Th>
            <Th>利用者</Th>
            <Th>操作</Th>
            <Th>対象</Th>
            <Th>内容</Th>
            <Th>IPアドレス</Th>
          </Tr>
        </Thead>
        <Tbody>
          {logs.length === 0 && (
            <Tr>
              <Td colSpan={6} className="text-center text-gray-400 py-8">
                条件に合う操作履歴がありません
              </Td>
            </Tr>
          )}
          {logs.map((log) => (
            <Tr key={log.id} className="align-top">
              <Td className="whitespace-nowrap text-xs">{formatTokyoDateTime(log.createdAt)}</Td>
              <Td className="whitespace-nowrap">{log.userName}</Td>
              <Td className="whitespace-nowrap">{AUDIT_ACTION_LABELS[log.action] ?? log.action}</Td>
              <Td>
                {log.targetType
                  ? `${AUDIT_TARGET_LABELS[log.targetType] ?? log.targetType} ${log.targetLabel ?? ''}`
                  : '-'}
              </Td>
              <Td className="text-xs">
                <AuditDetails details={formatAuditDetails(log.before, log.after)} />
              </Td>
              <Td className="font-mono text-xs">{log.ipAddress ?? '-'}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      {logs.length > 0 && (
        <div className="flex items-center justify-between px-4 py-3 text-sm text-gray-600">
          <span>{first}〜{last}件 / 全{total.toLocaleString('ja-JP')}件</span>
          <div className="flex gap-4">
            {query.page > 1 && <PageLink query={query} page={query.page - 1}>前へ</PageLink>}
            {last < total && <PageLink query={query} page={query.page + 1}>次へ</PageLink>}
          </div>
        </div>
      )}
    </Card>
  );
}

function AuditDetails({ details }: { details: string[] }) {
  if (details.length === 0) return '-';
  return (
    <ul className="space-y-0.5">
      {details.map((detail) => <li key={detail} className="break-all">{detail}</li>)}
    </ul>
  );
}

function PageLink({
  query, page, children,
}: {
  query: AuditLogQuery;
  page: number;
  children: string;
}) {
  const params = Object.entries({ ...query, page })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, String(value)]);
  return (
    <Link href={`/audit-logs?${new URLSearchParams(params)}`} className="text-blue-600 hover:underline">
      {children}
    </Link>
  );
}
