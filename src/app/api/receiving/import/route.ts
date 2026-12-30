import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  requireWarehouseRole, isSessionUser, apiError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudits } from '@/lib/audit';
import { assertNoImportErrors, readCsvBody, toImportErrorResponse } from '@/lib/csv-import';
import { parseReceivingCsv, type ImportError } from '@/lib/utils/csv-import';
import sql from '@/lib/db';

type CodeRow = { id: string; code: string };
const toIdMap = (rows: CodeRow[]) => new Map(rows.map((r) => [r.code, r.id]));

// CSVの入荷予定をまとめて登録する。1件でも誤りがあれば、1件も登録しない
export async function POST(req: NextRequest) {
  const user = await requireWarehouseRole('operator');
  if (!isSessionUser(user)) return user;

  try {
    const { orders, errors: formatErrors } = parseReceivingCsv(await readCsvBody(req));
    await sql.begin(async (tx) => {
      const itemCodes = orders.flatMap((o) => o.lines.map((l) => l.itemCode));
      const supplierCodes = orders.flatMap((o) => o.supplierCode ?? []);
      const itemIds = toIdMap(await tx<CodeRow[]>`
        SELECT id, code FROM items
        WHERE tenant_id = ${user.tenantId} AND is_active AND code = ANY(${itemCodes})
      `);
      const supplierIds = toIdMap(await tx<CodeRow[]>`
        SELECT id, code FROM partners
        WHERE tenant_id = ${user.tenantId} AND is_active AND type IN ('supplier', 'both')
          AND code = ANY(${supplierCodes})
      `);
      const existing = await tx<{ order_number: string }[]>`
        SELECT order_number FROM receiving_orders
        WHERE warehouse_id = ${user.warehouseId}
          AND order_number = ANY(${orders.map((o) => o.orderNumber)})
      `;
      const existingNumbers = new Set(existing.map((e) => e.order_number));

      const errors: ImportError[] = [...formatErrors];
      for (const { orderNumber, supplierCode, lines } of orders) {
        const [{ line }] = lines;
        if (existingNumbers.has(orderNumber)) {
          errors.push({ line, message: `入荷番号「${orderNumber}」はすでに登録されています` });
        }
        if (supplierCode && !supplierIds.has(supplierCode)) {
          errors.push({ line, message: `仕入先コード「${supplierCode}」の有効な仕入先がありません` });
        }
        for (const l of lines.filter((l) => !itemIds.has(l.itemCode))) {
          errors.push({ line: l.line, message: `商品コード「${l.itemCode}」の有効な商品がありません` });
        }
      }
      assertNoImportErrors(errors);

      const created = orders.map((order) => ({ ...order, id: randomUUID() }));
      await tx`
        INSERT INTO receiving_orders ${tx(created.map((o) => ({
          id: o.id, warehouse_id: user.warehouseId, order_number: o.orderNumber,
          supplier_id: o.supplierCode ? supplierIds.get(o.supplierCode)! : null,
          expected_date: o.expectedDate ?? null, note: o.note ?? null, created_by: user.id,
        })))}
      `;
      await tx`
        INSERT INTO receiving_order_lines ${tx(created.flatMap((o) => o.lines.map((l) => ({
          receiving_order_id: o.id, item_id: itemIds.get(l.itemCode)!, ordered_qty: l.orderedQty,
          lot_number: l.lotNumber ?? null, expiry_date: l.expiryDate ?? null,
        }))))}
      `;
      await recordAudits(tx, req.headers, user, created.map((o) => ({
        action: 'import', targetType: 'receiving_order', targetId: o.id, targetLabel: o.orderNumber,
        after: {
          expected_date: o.expectedDate ?? null,
          line_count: o.lines.length,
          total_qty: o.lines.reduce((sum, l) => sum + l.orderedQty, 0),
        },
      })));
    });
    return NextResponse.json({ count: orders.length }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError('同じ入荷番号が同時に登録されました。もう一度お試しください', 409);
    }
    return toImportErrorResponse(err) ?? toErrorResponse(err, '[POST /api/receiving/import]');
  }
}
