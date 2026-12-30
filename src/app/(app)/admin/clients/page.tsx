import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getTokyoDate } from '@/lib/utils/date';
import { isPlatformAdmin } from '@/lib/utils/role';
import {
  calcUsagePercent, getPlanLimits, getTenantLimits, ORDER_WARNING_PERCENT, PLAN_LABELS, type TenantContract,
} from '@/lib/utils/tenant';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { Plan } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'クライアント管理' };

interface ClientRow extends TenantContract {
  id: string;
  name: string;
  is_active: boolean;
  user_count: number;
  warehouse_count: number;
  monthly_orders: number;
}

const LIMIT_FIELDS = [
  { name: 'maxOrdersPerMonth', label: '受注数の上限（月）' },
  { name: 'maxUsers', label: 'ユーザー数の上限' },
  { name: 'maxWarehouses', label: '倉庫数の上限' },
] as const;

const toInputValue = (limit: number) => (limit === Infinity ? '' : String(limit));
const formatLimit = (limit: number) => (limit === Infinity ? '無制限' : limit.toLocaleString('ja-JP'));

// プランを選んだときに入力欄へ入れる、標準の上限
const PLAN_PRESETS = Object.fromEntries(
  (Object.keys(PLAN_LABELS) as Plan[]).map((plan) => {
    const limits = getPlanLimits(plan);
    return [plan, Object.fromEntries(LIMIT_FIELDS.map(({ name }) => [name, toInputValue(limits[name])]))];
  }),
);

const FIELDS: MasterField[] = [
  {
    name: 'plan', label: 'プラン', type: 'select', isRequired: true, presets: PLAN_PRESETS,
    options: Object.entries(PLAN_LABELS).map(([value, label]) => ({ value, label })),
  },
  ...LIMIT_FIELDS.map((field) => (
    { ...field, type: 'number' as const, min: 1, hint: 'エンタープライズは無制限のため、入力は不要です' }
  )),
];

async function getClients() {
  const { default: sql } = await import('@/lib/db');
  return sql<ClientRow[]>`
    SELECT
      t.id, t.name, t.plan, t.is_active,
      t.max_orders_per_month, t.max_users, t.max_warehouses,
      (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.is_active)::int AS user_count,
      (SELECT COUNT(*) FROM warehouses w WHERE w.tenant_id = t.id AND w.is_active)::int AS warehouse_count,
      (SELECT COUNT(*) FROM shipping_orders so
       JOIN warehouses w ON w.id = so.warehouse_id
       WHERE w.tenant_id = t.id
         AND so.created_at >= date_trunc('month', ${getTokyoDate()}::date::timestamp) AT TIME ZONE 'Asia/Tokyo'
      )::int AS monthly_orders
    FROM tenants t
    ORDER BY t.created_at DESC
  `;
}

export default async function ClientsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!isPlatformAdmin(session.user)) redirect('/');

  const clients = await getClients();

  return (
    <MasterManager
      title="クライアント管理"
      endpoint="/api/admin/clients"
      canCreate={false}
      fields={FIELDS}
      headers={['会社名', 'プラン', '今月の受注', 'ユーザー', '倉庫']}
      rows={clients.map((client) => {
        const limits = getTenantLimits(client);
        const usage = calcUsagePercent(client.monthly_orders, limits.maxOrdersPerMonth);
        return {
          id: client.id,
          label: client.name,
          isActive: client.is_active,
          cells: [
            client.name,
            PLAN_LABELS[client.plan],
            <span key="orders" className={usage >= ORDER_WARNING_PERCENT ? 'font-bold text-red-600' : ''}>
              {client.monthly_orders.toLocaleString('ja-JP')} / {formatLimit(limits.maxOrdersPerMonth)}
              {limits.maxOrdersPerMonth !== Infinity && `（${usage}%）`}
            </span>,
            `${client.user_count} / ${formatLimit(limits.maxUsers)}`,
            `${client.warehouse_count} / ${formatLimit(limits.maxWarehouses)}`,
          ],
          values: {
            plan: client.plan,
            ...Object.fromEntries(LIMIT_FIELDS.map(({ name }) => [name, toInputValue(limits[name])])),
          },
        };
      })}
    />
  );
}
