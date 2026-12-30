import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toCsvResponse, toErrorResponse,
} from '@/lib/api-helpers';
import { renderDailyReport, toPdfResponse } from '@/lib/pdf';
import { getDailyReport, getReportOwner } from '@/lib/reports';
import { DailyReportQuerySchema } from '@/lib/schemas';
import { toDailyCsv } from '@/lib/utils/reports';

export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const query = DailyReportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) return apiError('日付の指定に誤りがあります', 400);
  const { date, format } = query.data;

  try {
    const report = await getDailyReport(user.warehouseId, date);
    if (format === 'csv') return toCsvResponse(toDailyCsv(report), `入出荷日報_${date}.csv`);
    if (format === 'pdf') {
      const pdf = await renderDailyReport(report, await getReportOwner(user.warehouseId));
      return toPdfResponse(pdf, `入出荷日報_${date}.pdf`);
    }
    return NextResponse.json(report);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/reports/daily]');
  }
}
