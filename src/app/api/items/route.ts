import { NextRequest, NextResponse } from 'next/server';
import {
  requireSession, requireRole, isSessionUser, apiError, isUniqueViolation, paginate, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { ItemSchema, PaginationSchema } from '@/lib/schemas';
import { toLikePattern } from '@/lib/utils/search';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';
import { z } from 'zod';

const QuerySchema = PaginationSchema.extend({
  q: z.string().optional(),
  category: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const params = Object.fromEntries(req.nextUrl.searchParams);
  const query = QuerySchema.safeParse(params);
  if (!query.success) return apiError('Invalid query parameters', 400);

  const { page, limit, q, category } = query.data;
  const offset = (page - 1) * limit;

  const rows = await sql`
    SELECT *, COUNT(*) OVER() AS total_count
    FROM items
    WHERE tenant_id = ${user.tenantId}
      AND is_active = true
      ${q ? sql`AND (code ILIKE ${toLikePattern(q)} OR name ILIKE ${toLikePattern(q)})` : sql``}
      ${category ? sql`AND category = ${category}` : sql``}
    ORDER BY
      -- 完全に一致するものを先頭にし、部分一致が多くても候補から選べるようにする
      ${q ? sql`(lower(${q}) IN (lower(code), lower(name))) DESC,` : sql``}
      code
    LIMIT ${limit} OFFSET ${offset}
  `;

  const total = rows.length > 0 ? Number(rows[0].total_count) : 0;
  const data = rows.map(({ total_count: _, ...r }) => r);

  return paginate(data, total, page, limit);
}

export async function POST(req: NextRequest) {
  const user = await requireRole('manager');
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = ItemSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());

  try {
    const item = await sql.begin(async (tx) => {
      const [created] = await tx`
        INSERT INTO items (
          tenant_id, code, name, name_kana, category, unit,
          weight_g, barcode, lot_managed, expiry_managed,
          reorder_point, reorder_qty, unit_price
        ) VALUES (
          ${user.tenantId}, ${parsed.data.code}, ${parsed.data.name},
          ${parsed.data.nameKana || null}, ${parsed.data.category || null},
          ${parsed.data.unit}, ${parsed.data.weightG ?? null},
          ${parsed.data.barcode || null}, ${parsed.data.lotManaged},
          ${parsed.data.expiryManaged}, ${parsed.data.reorderPoint ?? null},
          ${parsed.data.reorderQty ?? null}, ${parsed.data.unitPrice}
        )
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'item', targetId: created.id, targetLabel: created.code,
        after: getRecordValues(created),
      });
      return created;
    });
    return NextResponse.json(item, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError(`商品コード「${parsed.data.code}」はすでに使われています`, 409);
    }
    return toErrorResponse(err, '[POST /api/items]');
  }
}
