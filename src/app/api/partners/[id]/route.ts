import { NextRequest, NextResponse } from 'next/server';
import {
  requireRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { PartnerUpdateSchema } from '@/lib/schemas';
import { getChanges } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireRole('manager');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = PartnerUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const partner = await sql.begin(async (tx) => {
      const [current] = await tx`
        SELECT * FROM partners WHERE id = ${id} AND tenant_id = ${user.tenantId} FOR UPDATE
      `;
      if (!current) throw new BusinessError('取引先が見つかりません', 404);

      if (!d.isActive) {
        const [openOrder] = await tx`
          SELECT 1 FROM receiving_orders
          WHERE supplier_id = ${id} AND status NOT IN ('completed', 'cancelled')
          UNION ALL
          SELECT 1 FROM shipping_orders
          WHERE customer_id = ${id} AND status NOT IN ('shipped', 'cancelled')
          LIMIT 1
        `;
        if (openOrder) {
          throw new BusinessError('未完了の入荷予定または出荷指示がある取引先は無効にできません', 422);
        }
      }

      const [updated] = await tx`
        UPDATE partners SET
          name = ${d.name}, type = ${d.type}, postal_code = ${d.postalCode || null},
          address = ${d.address || null}, tel = ${d.tel || null}, email = ${d.email || null},
          contact_name = ${d.contactName || null}, is_active = ${d.isActive}
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'partner', targetId: id, targetLabel: updated.code,
        ...getChanges(current, updated),
      });
      return updated;
    });
    return NextResponse.json(partner);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/partners/:id]');
  }
}
