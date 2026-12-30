import { NextRequest } from 'next/server';
import { requireWarehouseRole, isSessionUser, toErrorResponse } from '@/lib/api-helpers';
import { renderDeliveryNote, toPdfResponse } from '@/lib/pdf';
import { getDeliveryNote } from '@/lib/shipping-documents';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireWarehouseRole('viewer');
  if (!isSessionUser(user)) return user;

  const { id } = await params;
  try {
    const data = await getDeliveryNote(id, user.warehouseId);
    return toPdfResponse(await renderDeliveryNote(data), `納品書_${data.orderNumber}.pdf`);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/shipping/:id/delivery-note]');
  }
}
