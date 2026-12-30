import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  requireRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { UserUpdateSchema } from '@/lib/schemas';
import {
  assertCanAddActiveUser, getActiveWarehouse, lockTenantForAdminChange,
} from '@/lib/tenants';
import { getChanges } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireRole('admin');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = UserUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const passwordHash = d.password ? await bcrypt.hash(d.password, 10) : null;
    const updated = await sql.begin(async (tx) => {
      const { maxUsers } = await lockTenantForAdminChange(tx, user);

      const [current] = await tx`
        SELECT id, name, role, is_active, warehouse_id,
               (SELECT w.name FROM warehouses w WHERE w.id = users.warehouse_id) AS warehouse
        FROM users
        WHERE id = ${id} AND tenant_id = ${user.tenantId}
        FOR UPDATE
      `;
      if (!current) throw new BusinessError('ユーザーが見つかりません', 404);

      if (current.id === user.id && (!d.isActive || d.role !== 'admin')) {
        throw new BusinessError('自分自身のロール変更と無効化はできません', 422);
      }
      if (d.isActive && !current.is_active) {
        await assertCanAddActiveUser(tx, user.tenantId, maxUsers);
      }
      const warehouse = d.warehouseId === current.warehouse_id
        ? current.warehouse
        : (await getActiveWarehouse(tx, user.tenantId, d.warehouseId)).name;

      const [row] = await tx`
        UPDATE users SET
          name = ${d.name}, role = ${d.role}, warehouse_id = ${d.warehouseId},
          is_active = ${d.isActive}, password_hash = COALESCE(${passwordHash}, password_hash),
          -- パスワードを再設定したら、それまでのログインを無効にし、ログイン失敗によるロックも解除する
          session_version = session_version + CASE WHEN ${passwordHash !== null} THEN 1 ELSE 0 END,
          failed_login_count = CASE WHEN ${passwordHash !== null} THEN 0 ELSE failed_login_count END,
          locked_until = CASE WHEN ${passwordHash !== null} THEN NULL ELSE locked_until END
        WHERE id = ${id}
        RETURNING id, email, name, role, warehouse_id, is_active
      `;
      const changes = getChanges(current, { ...row, warehouse });
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'user', targetId: id, targetLabel: row.email,
        before: changes.before,
        after: { ...changes.after, ...(passwordHash && { password: '再設定' }) },
      });
      return row;
    });
    return NextResponse.json(updated);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/users/:id]');
  }
}
