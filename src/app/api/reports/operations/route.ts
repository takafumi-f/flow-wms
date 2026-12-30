import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toCsvResponse, toErrorResponse,
} from '@/lib/api-helpers';
import { getOperationsReport } from '@/lib/reports';
import { OperationsReportQuerySchema } from '@/lib/schemas';
import { MAX_OPERATION_DAYS, toOperationsCsv } from '@/lib/utils/reports';

export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const query = OperationsReportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) {
    return apiError(`条件の指定に誤りがあります。期間は今日までの、最長${MAX_OPERATION_DAYS}日です`, 400);
  }

  try {
    const report = await getOperationsReport(user.warehouseId, query.data);
    if (query.data.format === 'csv') {
      return toCsvResponse(toOperationsCsv(report), `作業実績_${report.dateFrom}_${report.dateTo}.csv`);
    }
    return NextResponse.json(report);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/reports/operations]');
  }
}
