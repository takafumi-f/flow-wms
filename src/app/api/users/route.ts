import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  requireRole, isSessionUser, apiError, BusinessError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { UserSchema } from '@/lib/schemas';
import {
  assertCanAddActiveUser, getActiveWarehouse, lockTenantForAdminChange,
} from '@/lib/tenants';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await requireRole('admin');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = UserSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;
  const duplicateMessage = `メールアドレス「${d.email}」はすでに使われています`;

  try {
    const passwordHash = await bcrypt.hash(d.password, 10);
    const created = await sql.begin(async (tx) => {
      const { maxUsers } = await lockTenantForAdminChange(tx, user);
      await assertCanAddActiveUser(tx, user.tenantId, maxUsers);
      const warehouse = await getActiveWarehouse(tx, user.tenantId, d.warehouseId);

      // 大文字・小文字だけが違うメールアドレスも重複とみなす
      const [duplicate] = await tx`SELECT 1 FROM users WHERE lower(email) = lower(${d.email})`;
      if (duplicate) throw new BusinessError(duplicateMessage, 409);

      const [row] = await tx`
        INSERT INTO users (tenant_id, warehouse_id, email, password_hash, name, role)
        VALUES (
          ${user.tenantId}, ${d.warehouseId}, ${d.email}, ${passwordHash}, ${d.name}, ${d.role}
        )
        RETURNING id, email, name, role, warehouse_id, is_active
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'user', targetId: row.id, targetLabel: row.email,
        after: { ...getRecordValues(row), warehouse: warehouse.name },
      });
      return row;
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) return apiError(duplicateMessage, 409);
    return toErrorResponse(err, '[POST /api/users]');
  }
}
