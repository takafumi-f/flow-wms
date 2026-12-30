import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { MASTER_LIST_LIMIT, parseMasterSearch, type MasterSearchParams } from '@/lib/master';
import { ITEM_COLUMNS } from '@/lib/utils/csv-import';
import { hasRole } from '@/lib/utils/role';
import { CsvImport } from '@/components/ui/csv-import';
import { Badge } from '@/components/ui/badge';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '商品マスタ' };

const fields: MasterField[] = [
  { name: 'code', label: '商品コード', type: 'text', isRequired: true, isFixedAfterCreate: true, maxLength: 100 },
  { name: 'name', label: '商品名', type: 'text', isRequired: true, maxLength: 255 },
  { name: 'nameKana', label: '商品名（カナ）', type: 'text', maxLength: 255 },
  { name: 'category', label: 'カテゴリ', type: 'text', maxLength: 100 },
  { name: 'unit', label: '単位', type: 'text', isRequired: true, maxLength: 50, defaultValue: '個' },
  { name: 'barcode', label: 'バーコード', type: 'text', maxLength: 100 },
  { name: 'weightG', label: '重量(g)', type: 'number', min: 1 },
  { name: 'unitPrice', label: '単価(円)', type: 'number', min: 0 },
  { name: 'reorderPoint', label: '発注点', type: 'number', min: 0 },
  { name: 'reorderQty', label: '発注数量', type: 'number', min: 1 },
  { name: 'lotManaged', label: 'ロット管理（入荷検品でロット番号が必須）', type: 'checkbox' },
  { name: 'expiryManaged', label: '期限管理（入荷検品で賞味期限が必須）', type: 'checkbox' },
];

interface ItemRow {
  id: string;
  code: string;
  name: string;
  name_kana: string | null;
  category: string | null;
  unit: string;
  weight_g: number | null;
  barcode: string | null;
  lot_managed: boolean;
  serial_managed: boolean;
  expiry_managed: boolean;
  reorder_point: number | null;
  reorder_qty: number | null;
  unit_price: number | null;
  is_active: boolean;
}

export default async function ItemsPage({ searchParams }: { searchParams: MasterSearchParams }) {
  const session = await auth();
  if (!session?.user) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const { q, pattern, showInactive } = await parseMasterSearch(searchParams);
  const { default: sql } = await import('@/lib/db');
  const items = await sql<ItemRow[]>`
    SELECT * FROM items
    WHERE tenant_id = ${session.user.tenantId}
      ${showInactive ? sql`` : sql`AND is_active`}
      ${q ? sql`AND (code ILIKE ${pattern} OR name ILIKE ${pattern} OR barcode = ${q})` : sql``}
    ORDER BY code
    LIMIT ${MASTER_LIST_LIMIT}
  `;

  return (
    <div className="space-y-4">
      <CsvImport
        title="商品のCSV取込"
        endpoint="/api/items/import"
        templateName="items.csv"
        columns={ITEM_COLUMNS.map(({ header, hint, isRequired }) => ({ header, hint, isRequired }))}
        unit="件の商品"
      />
      <MasterManager
        title="商品マスタ"
        endpoint="/api/items"
        fields={fields}
        search={{ placeholder: 'コード・商品名・バーコード', q, showInactive, limit: MASTER_LIST_LIMIT }}
        headers={['商品コード', '商品名', 'カテゴリ', '単位', 'バーコード', '管理方式', '発注点']}
        rows={items.map((item) => ({
          id: item.id,
          label: item.code,
          isActive: item.is_active,
          cells: [
            <span key="code" className="font-mono text-xs">{item.code}</span>,
            item.name,
            item.category ?? '-',
            item.unit,
            <span key="barcode" className="font-mono text-xs">{item.barcode ?? '-'}</span>,
            <span key="managed" className="flex flex-wrap gap-1">
              {item.lot_managed && <Badge variant="info">ロット</Badge>}
              {item.expiry_managed && <Badge variant="warning">期限</Badge>}
              {item.serial_managed && <Badge>シリアル</Badge>}
              {!item.lot_managed && !item.expiry_managed && !item.serial_managed && '-'}
            </span>,
            item.reorder_point?.toLocaleString() ?? '-',
          ],
          values: {
            code: item.code,
            name: item.name,
            nameKana: item.name_kana,
            category: item.category,
            unit: item.unit,
            barcode: item.barcode,
            weightG: item.weight_g,
            unitPrice: item.unit_price,
            reorderPoint: item.reorder_point,
            reorderQty: item.reorder_qty,
            lotManaged: item.lot_managed,
            expiryManaged: item.expiry_managed,
          },
        }))}
      />
    </div>
  );
}
