import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getTenantLimits, type TenantContract } from '@/lib/utils/tenant';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '倉庫管理' };

const FIELDS: MasterField[] = [
  { name: 'code', label: 'コード', type: 'text', isRequired: true, isFixedAfterCreate: true, maxLength: 50 },
  { name: 'name', label: '倉庫名', type: 'text', isRequired: true, maxLength: 255 },
  { name: 'address', label: '住所', type: 'text', maxLength: 500, hint: '納品書に印刷します' },
  { name: 'tel', label: '電話番号', type: 'text', maxLength: 20, hint: '納品書に印刷します' },
];

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  address: string | null;
  tel: string | null;
  is_active: boolean;
  user_count: number;
}

export default async function WarehousesPage() {
  const session = await auth();
  if (!session?.user) return null;
  if (session.user.role !== 'admin') redirect('/');

  const { tenantId } = session.user;
  const { default: sql } = await import('@/lib/db');
  const [warehouses, [tenant]] = await Promise.all([
    sql<WarehouseRow[]>`
      SELECT w.id, w.code, w.name, w.address, w.tel, w.is_active, COUNT(u.id)::int AS user_count
      FROM warehouses w
      LEFT JOIN users u ON u.warehouse_id = w.id AND u.is_active
      WHERE w.tenant_id = ${tenantId}
      GROUP BY w.id
      ORDER BY w.code
    `,
    sql<TenantContract[]>`
      SELECT plan, max_orders_per_month, max_users, max_warehouses FROM tenants WHERE id = ${tenantId}
    `,
  ]);
  const activeCount = warehouses.filter((w) => w.is_active).length;
  const { maxWarehouses } = getTenantLimits(tenant);

  return (
    <MasterManager
      title="倉庫管理"
      endpoint="/api/warehouses"
      note={`有効な倉庫は${activeCount}か所です（ご契約の上限: ${
        maxWarehouses === Infinity ? '無制限' : `${maxWarehouses}か所`
      }）。追加した倉庫は、ユーザー管理で担当者を決めると使えるようになります。`}
      fields={FIELDS}
      headers={['コード', '倉庫名', '住所', '電話番号', '担当者数']}
      rows={warehouses.map((w) => ({
        id: w.id,
        label: w.name,
        isActive: w.is_active,
        cells: [w.code, w.name, w.address ?? '-', w.tel ?? '-', `${w.user_count}人`],
        values: { code: w.code, name: w.name, address: w.address, tel: w.tel },
      }))}
    />
  );
}
