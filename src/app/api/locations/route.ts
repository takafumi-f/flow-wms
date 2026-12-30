import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { LocationSchema } from '@/lib/schemas';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = LocationSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;

  try {
    const location = await sql.begin(async (tx) => {
      const [created] = await tx`
        INSERT INTO locations (
          warehouse_id, code, zone, aisle, bay, level, location_type, capacity_weight_g
        ) VALUES (
          ${user.warehouseId}, ${d.code}, ${d.zone}, ${d.aisle || null}, ${d.bay || null},
          ${d.level || null}, ${d.locationType}, ${d.capacityWeightG ?? null}
        )
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'location', targetId: created.id, targetLabel: created.code,
        after: getRecordValues(created),
      });
      return created;
    });
    return NextResponse.json(location, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError(`棚コード「${d.code}」はすでに使われています`, 409);
    }
    return toErrorResponse(err, '[POST /api/locations]');
  }
}
