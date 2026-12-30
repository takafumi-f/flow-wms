import { NextRequest, NextResponse } from 'next/server';
import {
  requirePlatformAdmin, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { ClientUpdateSchema } from '@/lib/schemas';
import { getChanges } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requirePlatformAdmin();
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = ClientUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const client = await sql.begin(async (tx) => {
      const [current] = await tx`
        SELECT id, name, plan, max_orders_per_month, max_users, max_warehouses, is_active, is_platform_owner
        FROM tenants WHERE id = ${id} FOR NO KEY UPDATE
      `;
      if (!current) throw new BusinessError('契約会社が見つかりません', 404);
      if (current.is_platform_owner && !d.isActive) {
        throw new BusinessError('運営会社は無効にできません', 422);
      }

      const limits = d.plan === 'enterprise' ? {} : {
        max_orders_per_month: d.maxOrdersPerMonth, max_users: d.maxUsers, max_warehouses: d.maxWarehouses,
      };
      const [updated] = await tx`
        UPDATE tenants SET ${tx({ plan: d.plan, is_active: d.isActive, ...limits })}
        WHERE id = ${id}
        RETURNING id, name, plan, max_orders_per_month, max_users, max_warehouses, is_active
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'tenant', targetId: id, targetLabel: updated.name,
        ...getChanges(current, updated),
      });
      return updated;
    });
    return NextResponse.json(client);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/admin/clients/:id]');
  }
}
