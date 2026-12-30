import { NextResponse } from 'next/server';
import { requireWarehouseRole, isSessionUser, toErrorResponse } from '@/lib/api-helpers';
import { getAlerts } from '@/lib/alerts';
import { hasRole } from '@/lib/utils/role';

export async function GET() {
  const user = await requireWarehouseRole('viewer');
  if (!isSessionUser(user)) return user;

  try {
    const alerts = await getAlerts(user.warehouseId, {
      includeEfficiency: hasRole(user.role, 'manager'),
    });
    return NextResponse.json(alerts);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/alerts]');
  }
}
