import { NextRequest, NextResponse } from 'next/server';
import {
  requireRole, isSessionUser, apiError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudits } from '@/lib/audit';
import { assertNoImportErrors, readCsvBody, toImportErrorResponse } from '@/lib/csv-import';
import { getRecordValues } from '@/lib/utils/audit';
import { parseItemCsv } from '@/lib/utils/csv-import';
import sql from '@/lib/db';

// CSVの商品をまとめて登録する。1件でも誤りがあれば、1件も登録しない
export async function POST(req: NextRequest) {
  const user = await requireRole('manager');
  if (!isSessionUser(user)) return user;

  try {
    const { items, errors } = parseItemCsv(await readCsvBody(req));
    const count = await sql.begin(async (tx) => {
      const existing = await tx<{ code: string }[]>`
        SELECT code FROM items
        WHERE tenant_id = ${user.tenantId} AND code = ANY(${items.map((i) => i.value.code)})
      `;
      const existingCodes = new Set(existing.map((e) => e.code));
      assertNoImportErrors([
        ...errors,
        ...items.filter((i) => existingCodes.has(i.value.code)).map((i) => ({
          line: i.line, message: `商品コード「${i.value.code}」はすでに登録されています`,
        })),
      ]);

      const created = await tx`
        INSERT INTO items ${tx(items.map(({ value: d }) => ({
          tenant_id: user.tenantId, code: d.code, name: d.name, name_kana: d.nameKana ?? null,
          category: d.category ?? null, unit: d.unit, weight_g: d.weightG ?? null,
          barcode: d.barcode ?? null, lot_managed: d.lotManaged, expiry_managed: d.expiryManaged,
          reorder_point: d.reorderPoint ?? null, reorder_qty: d.reorderQty ?? null,
          unit_price: d.unitPrice,
        })))}
        RETURNING *
      `;
      await recordAudits(tx, req.headers, user, created.map((item) => ({
        action: 'import', targetType: 'item', targetId: item.id, targetLabel: item.code,
        after: getRecordValues(item),
      })));
      return created.length;
    });
    return NextResponse.json({ count }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError('同じ商品コードが同時に登録されました。もう一度お試しください', 409);
    }
    return toImportErrorResponse(err) ?? toErrorResponse(err, '[POST /api/items/import]');
  }
}
