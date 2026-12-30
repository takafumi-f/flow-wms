import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { MASTER_LIST_LIMIT, parseMasterSearch, type MasterSearchParams } from '@/lib/master';
import { hasRole } from '@/lib/utils/role';
import { Badge } from '@/components/ui/badge';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { PartnerType } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '取引先マスタ' };

const typeLabel: Record<PartnerType, { label: string; variant: 'info' | 'success' | 'default' }> = {
  supplier: { label: '仕入先', variant: 'info' },
  customer: { label: '得意先', variant: 'success' },
  both: { label: '両方', variant: 'default' },
};

const fields: MasterField[] = [
  { name: 'code', label: '取引先コード', type: 'text', isRequired: true, isFixedAfterCreate: true, maxLength: 100 },
  { name: 'name', label: '取引先名', type: 'text', isRequired: true, maxLength: 255 },
  {
    name: 'type',
    label: '取引区分',
    type: 'select',
    isRequired: true,
    defaultValue: 'supplier',
    options: Object.entries(typeLabel).map(([value, { label }]) => ({ value, label })),
  },
  { name: 'postalCode', label: '郵便番号', type: 'text', maxLength: 10 },
  { name: 'address', label: '住所', type: 'text', maxLength: 500 },
  { name: 'tel', label: '電話番号', type: 'text', maxLength: 20 },
  { name: 'email', label: 'メールアドレス', type: 'email', maxLength: 255 },
  { name: 'contactName', label: '担当者名', type: 'text', maxLength: 255 },
];

interface PartnerRow {
  id: string;
  code: string;
  name: string;
  type: PartnerType;
  postal_code: string | null;
  address: string | null;
  tel: string | null;
  email: string | null;
  contact_name: string | null;
  is_active: boolean;
}

export default async function PartnersPage({ searchParams }: { searchParams: MasterSearchParams }) {
  const session = await auth();
  if (!session?.user) return null;
  if (!hasRole(session.user.role, 'manager')) redirect('/');

  const { q, pattern, showInactive } = await parseMasterSearch(searchParams);
  const { default: sql } = await import('@/lib/db');
  const partners = await sql<PartnerRow[]>`
    SELECT * FROM partners
    WHERE tenant_id = ${session.user.tenantId}
      ${showInactive ? sql`` : sql`AND is_active`}
      ${q ? sql`AND (code ILIKE ${pattern} OR name ILIKE ${pattern})` : sql``}
    ORDER BY code
    LIMIT ${MASTER_LIST_LIMIT}
  `;

  return (
    <MasterManager
      title="取引先マスタ"
      endpoint="/api/partners"
      fields={fields}
      search={{ placeholder: 'コード・取引先名', q, showInactive, limit: MASTER_LIST_LIMIT }}
      headers={['取引先コード', '取引先名', '区分', '電話番号', 'メールアドレス', '住所']}
      rows={partners.map((partner) => ({
        id: partner.id,
        label: partner.code,
        isActive: partner.is_active,
        cells: [
          <span key="code" className="font-mono text-xs">{partner.code}</span>,
          partner.name,
          <Badge key="type" variant={typeLabel[partner.type]?.variant} className="whitespace-nowrap">
            {typeLabel[partner.type]?.label ?? partner.type}
          </Badge>,
          partner.tel ?? '-',
          <span key="email" className="text-xs">{partner.email ?? '-'}</span>,
          <span key="address" className="text-xs">{partner.address ?? '-'}</span>,
        ],
        values: {
          code: partner.code,
          name: partner.name,
          type: partner.type,
          postalCode: partner.postal_code,
          address: partner.address,
          tel: partner.tel,
          email: partner.email,
          contactName: partner.contact_name,
        },
      }))}
    />
  );
}
