import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, toCsvResponse, toErrorResponse,
} from '@/lib/api-helpers';
import { renderInventoryReport, toPdfResponse } from '@/lib/pdf';
import { getInventoryReport, getReportOwner } from '@/lib/reports';
import { DailyReportQuerySchema } from '@/lib/schemas';
import { MAX_PDF_ITEMS, toInventoryCsv } from '@/lib/utils/reports';

export async function GET(req: NextRequest) {
  const user = await requireWarehouseRole('manager');
  if (!isSessionUser(user)) return user;

  const query = DailyReportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) return apiError('日付の指定に誤りがあります', 400);
  const { date, format } = query.data;

  try {
    const report = await getInventoryReport(user.warehouseId, date);
    if (format === 'csv') return toCsvResponse(toInventoryCsv(report), `在庫レポート_${date}.csv`);
    if (format === 'pdf') {
      if (report.items.length > MAX_PDF_ITEMS) {
        return apiError(`${MAX_PDF_ITEMS.toLocaleString('ja-JP')}件を超えるため、CSV出力を使ってください`, 422);
      }
      const pdf = await renderInventoryReport(report, await getReportOwner(user.warehouseId));
      return toPdfResponse(pdf, `在庫レポート_${date}.pdf`);
    }
    return NextResponse.json(report);
  } catch (err) {
    return toErrorResponse(err, '[GET /api/reports/inventory]');
  }
}
