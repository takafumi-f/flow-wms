import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { ROLE_LABELS } from '@/lib/utils/role';
import { MasterManager, type MasterField } from '@/components/master/master-manager';
import type { UserRole } from '@/types';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ユーザー管理' };

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  is_active: boolean;
  last_login_at: Date | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
}

export default async function UsersPage() {
  const session = await auth();
  if (!session?.user) return null;
  if (session.user.role !== 'admin') redirect('/');

  const { tenantId } = session.user;
  const { default: sql } = await import('@/lib/db');
  const [users, warehouses] = await Promise.all([
    sql<UserRow[]>`
      SELECT u.id, u.email, u.name, u.role, u.is_active, u.last_login_at,
             u.warehouse_id, w.name AS warehouse_name
      FROM users u
      LEFT JOIN warehouses w ON w.id = u.warehouse_id
      WHERE u.tenant_id = ${tenantId}
      ORDER BY u.created_at, u.id
    `,
    sql<{ value: string; label: string }[]>`
      SELECT id AS value, name AS label FROM warehouses
      WHERE tenant_id = ${tenantId} AND is_active
      ORDER BY code
    `,
  ]);

  const fields: MasterField[] = [
    { name: 'name', label: '名前', type: 'text', isRequired: true, maxLength: 255 },
    { name: 'email', label: 'メールアドレス', type: 'email', isRequired: true, isFixedAfterCreate: true, maxLength: 255 },
    {
      name: 'password',
      label: 'パスワード',
      type: 'password',
      isRequired: true,
      maxLength: 72,
      hint: '8文字以上で、英字・数字・記号を含めてください。編集時は、変更する場合だけ入力します',
    },
    {
      name: 'role',
      label: 'ロール',
      type: 'select',
      isRequired: true,
      defaultValue: 'operator',
      options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      name: 'warehouseId',
      label: '担当倉庫',
      type: 'select',
      isRequired: true,
      defaultValue: warehouses[0]?.value ?? '',
      options: [{ value: '', label: '選択してください' }, ...warehouses],
    },
  ];

  return (
    <MasterManager
      title="ユーザー管理"
      endpoint="/api/users"
      fields={fields}
      headers={['名前', 'メールアドレス', '権限', '担当倉庫', '最終ログイン']}
      rows={users.map((user) => ({
        id: user.id,
        label: user.name,
        isActive: user.is_active,
        cells: [
          user.name,
          <span key="email" className="text-xs">{user.email}</span>,
          ROLE_LABELS[user.role] ?? user.role,
          user.warehouse_name ?? '未設定',
          <span key="login" className="text-xs">
            {user.last_login_at?.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) ?? '未ログイン'}
          </span>,
        ],
        values: {
          name: user.name,
          email: user.email,
          password: null,
          role: user.role,
          warehouseId: user.warehouse_id,
        },
      }))}
    />
  );
}
