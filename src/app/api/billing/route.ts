import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toErrorResponse,
} from '@/lib/api-helpers';
import { getBillingUsage } from '@/lib/billing';
import { buildBillingLines, getBillingPeriod, toBillingCsv } from '@/lib/utils/billing';
import { getTokyoDate } from '@/lib/utils/date';

export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const today = getTokyoDate();
  const params = req.nextUrl.searchParams;
  const period = getBillingPeriod(
    Number(params.get('year') ?? today.slice(0, 4)),
    Number(params.get('month') ?? today.slice(5, 7)),
    today,
  );
  if (!period) return apiError('対象月の指定に誤りがあります', 400);

  try {
    const usage = await getBillingUsage(user.warehouseId, period);
    const { lines, total } = buildBillingLines(usage);
    const { year, month, isPartial } = period;

    if (params.get('format') === 'csv') {
      const fileName = `billing-${year}-${String(month).padStart(2, '0')}.csv`;
      return new NextResponse(toBillingCsv(lines, total), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileName}"`,
        },
      });
    }

    const [storage, inbound, outbound] = lines;
    return NextResponse.json({
      year, month, isPartial, ...usage,
      storageFee: storage.amount,
      inboundFee: inbound.amount,
      outboundFee: outbound.amount,
      total,
    });
  } catch (err) {
    return toErrorResponse(err, '[GET /api/billing]');
  }
}
