import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { MASTER_LIST_LIMIT, parseMasterSearch, type MasterSearchParams } from '@/lib/master';
import { hasRole } from '@/lib/utils/role';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { LocationType } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ロケーション管理' };

const typeLabel: Record<LocationType, string> = {
  picking: 'ピッキング',
  bulk: '保管',
  staging: '仮置き',
  receiving: '入荷',
  shipping: '出荷',
};

const fields: MasterField[] = [
  {
    name: 'code',
    label: '棚コード',
    type: 'text',
    isRequired: true,
    isFixedAfterCreate: true,
    maxLength: 50,
    hint: '英数字とハイフン（例: A-01-01-1）',
  },
  { name: 'zone', label: 'ゾーン', type: 'text', isRequired: true, maxLength: 50 },
  { name: 'aisle', label: '通路', type: 'text', maxLength: 10 },
  { name: 'bay', label: '棚', type: 'text', maxLength: 10 },
  { name: 'level', label: '段', type: 'text', maxLength: 10 },
  {
    name: 'locationType',
    label: '種別',
    type: 'select',
    isRequired: true,
    defaultValue: 'picking',
    options: Object.entries(typeLabel).map(([value, label]) => ({ value, label })),
  },
  { name: 'capacityWeightG', label: '最大重量(g)', type: 'number', min: 1 },
];

interface LocationRow {
  id: string;
  code: string;
  zone: string | null;
  aisle: string | null;
  bay: string | null;
  level: string | null;
  location_type: LocationType;
  capacity_weight_g: number | null;
  is_active: boolean;
  quantity: number;
}

export default async function LocationsPage({ searchParams }: { searchParams: MasterSearchParams }) {
  const session = await auth();
  if (!session?.user?.warehouseId) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const { q, pattern, showInactive } = await parseMasterSearch(searchParams);
  const { default: sql } = await import('@/lib/db');
  const locations = await sql<LocationRow[]>`
    SELECT l.*, COALESCE(
      (SELECT SUM(inv.quantity) FROM inventory inv WHERE inv.location_id = l.id), 0
    )::int AS quantity
    FROM locations l
    WHERE l.warehouse_id = ${session.user.warehouseId}
      ${showInactive ? sql`` : sql`AND l.is_active`}
      ${q ? sql`AND (l.code ILIKE ${pattern} OR l.zone ILIKE ${pattern})` : sql``}
    ORDER BY l.code
    LIMIT ${MASTER_LIST_LIMIT}
  `;

  return (
    <MasterManager
      title="ロケーション管理"
      endpoint="/api/locations"
      fields={fields}
      search={{ placeholder: '棚コード・ゾーン', q, showInactive, limit: MASTER_LIST_LIMIT }}
      headers={['棚コード', 'ゾーン', '種別', '最大重量', '在庫数']}
      rows={locations.map((location) => ({
        id: location.id,
        label: location.code,
        isActive: location.is_active,
        cells: [
          <span key="code" className="font-mono">{location.code}</span>,
          location.zone ?? '-',
          typeLabel[location.location_type] ?? location.location_type,
          location.capacity_weight_g
            ? `${(location.capacity_weight_g / 1000).toLocaleString()}kg`
            : '-',
          location.quantity.toLocaleString(),
        ],
        values: {
          code: location.code,
          zone: location.zone,
          aisle: location.aisle,
          bay: location.bay,
          level: location.level,
          locationType: location.location_type,
          capacityWeightG: location.capacity_weight_g,
        },
      }))}
    />
  );
}
