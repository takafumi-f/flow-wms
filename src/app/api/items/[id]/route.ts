import { NextRequest, NextResponse } from 'next/server';
import {
  requireRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { ItemUpdateSchema } from '@/lib/schemas';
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
  const parsed = ItemUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const item = await sql.begin(async (tx) => {
      const [current] = await tx`
        SELECT * FROM items WHERE id = ${id} AND tenant_id = ${user.tenantId} FOR UPDATE
      `;
      if (!current) throw new BusinessError('商品が見つかりません', 404);

      if (!d.isActive) {
        const [stock] = await tx`
          SELECT 1 FROM inventory WHERE item_id = ${id} AND quantity > 0 LIMIT 1
        `;
        if (stock) throw new BusinessError('在庫がある商品は無効にできません', 422);
      }

      const [updated] = await tx`
        UPDATE items SET
          name = ${d.name}, name_kana = ${d.nameKana || null}, category = ${d.category || null},
          unit = ${d.unit}, weight_g = ${d.weightG ?? null}, barcode = ${d.barcode || null},
          lot_managed = ${d.lotManaged}, expiry_managed = ${d.expiryManaged},
          reorder_point = ${d.reorderPoint ?? null}, reorder_qty = ${d.reorderQty ?? null},
          unit_price = ${d.unitPrice}, is_active = ${d.isActive}
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'item', targetId: id, targetLabel: updated.code,
        ...getChanges(current, updated),
      });
      return updated;
    });
    return NextResponse.json(item);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/items/:id]');
  }
}
