import { NextRequest } from 'next/server';
import { requireWarehouseRole, isSessionUser, toErrorResponse } from '@/lib/api-helpers';
import { renderPickingList, toPdfResponse } from '@/lib/pdf';
import { getPickingList } from '@/lib/shipping-documents';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  try {
    const data = await getPickingList(id, user.warehouseId);
    return toPdfResponse(await renderPickingList(data), `ピッキングリスト_${data.orderNumber}.pdf`);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/shipping/:id/picking-list]');
  }
}
