import { NextRequest, NextResponse } from 'next/server';
import type { TransactionSql } from 'postgres';
import {
  requireRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { WarehouseUpdateSchema } from '@/lib/schemas';
import { assertCanAddActiveWarehouse, lockTenantForAdminChange } from '@/lib/tenants';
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
  const parsed = WarehouseUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const warehouse = await sql.begin(async (tx) => {
      const { maxWarehouses } = await lockTenantForAdminChange(tx, user);

      const [current] = await tx`
        SELECT * FROM warehouses WHERE id = ${id} AND tenant_id = ${user.tenantId} FOR UPDATE
      `;
      if (!current) throw new BusinessError('倉庫が見つかりません', 404);

      if (d.isActive && !current.is_active) {
        await assertCanAddActiveWarehouse(tx, user.tenantId, maxWarehouses);
      }
      if (!d.isActive && current.is_active) await assertNotInUse(tx, id);

      const [updated] = await tx`
        UPDATE warehouses SET
          name = ${d.name}, address = ${d.address || null}, tel = ${d.tel || null},
          is_active = ${d.isActive}
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'warehouse', targetId: id, targetLabel: updated.code,
        ...getChanges(current, updated),
      });
      return updated;
    });
    return NextResponse.json(warehouse);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/warehouses/:id]');
  }
}

async function assertNotInUse(tx: TransactionSql, id: string): Promise<void> {
  const [use] = await tx`
    SELECT
      EXISTS (SELECT 1 FROM users WHERE warehouse_id = ${id} AND is_active) AS has_users,
      EXISTS (SELECT 1 FROM inventory WHERE warehouse_id = ${id} AND quantity > 0) AS has_stock,
      EXISTS (
        SELECT 1 FROM receiving_orders
        WHERE warehouse_id = ${id} AND status NOT IN ('completed', 'cancelled')
      ) OR EXISTS (
        SELECT 1 FROM shipping_orders
        WHERE warehouse_id = ${id} AND status NOT IN ('shipped', 'cancelled')
      ) AS has_orders
  `;
  if (use.has_users) {
    throw new BusinessError('有効なユーザーが担当している倉庫は無効にできません', 422);
  }
  if (use.has_stock) throw new BusinessError('在庫が残っている倉庫は無効にできません', 422);
  if (use.has_orders) {
    throw new BusinessError('未完了の入荷予定または出荷指示がある倉庫は無効にできません', 422);
  }
}
