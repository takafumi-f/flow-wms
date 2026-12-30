import { NextRequest, NextResponse } from 'next/server';
import {
  requireRole, isSessionUser, apiError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { WarehouseSchema } from '@/lib/schemas';
import { assertCanAddActiveWarehouse, lockTenantForAdminChange } from '@/lib/tenants';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await requireRole('admin');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = WarehouseSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const warehouse = await sql.begin(async (tx) => {
      const { maxWarehouses } = await lockTenantForAdminChange(tx, user);
      await assertCanAddActiveWarehouse(tx, user.tenantId, maxWarehouses);

      const [created] = await tx`
        INSERT INTO warehouses (tenant_id, code, name, address, tel)
        VALUES (${user.tenantId}, ${d.code}, ${d.name}, ${d.address || null}, ${d.tel || null})
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'warehouse', targetId: created.id, targetLabel: created.code,
        after: getRecordValues(created),
      });
      return created;
    });
    return NextResponse.json(warehouse, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError(`倉庫コード「${d.code}」はすでに使われています`, 409);
    }
    return toErrorResponse(err, '[POST /api/warehouses]');
  }
}
