import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, BusinessError, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { LocationUpdateSchema } from '@/lib/schemas';
import { getChanges } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = LocationUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const location = await sql.begin(async (tx) => {
      // 格納処理（lockActiveLocation）と排他し、無効化した棚に在庫が入らないようにする
      const [current] = await tx`
        SELECT * FROM locations
        WHERE id = ${id} AND warehouse_id = ${user.warehouseId}
        FOR UPDATE
      `;
      if (!current) throw new BusinessError('棚が見つかりません', 404);

      if (!d.isActive) {
        const [stock] = await tx`
          SELECT 1 FROM inventory WHERE location_id = ${id} AND quantity > 0 LIMIT 1
        `;
        if (stock) throw new BusinessError('在庫がある棚は無効にできません', 422);
      }

      const [updated] = await tx`
        UPDATE locations SET
          zone = ${d.zone}, aisle = ${d.aisle || null}, bay = ${d.bay || null},
          level = ${d.level || null}, location_type = ${d.locationType},
          capacity_weight_g = ${d.capacityWeightG ?? null}, is_active = ${d.isActive}
        WHERE id = ${id}
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'update', targetType: 'location', targetId: id, targetLabel: updated.code,
        ...getChanges(current, updated),
      });
      return updated;
    });
    return NextResponse.json(location);
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/locations/:id]');
  }
}
