import { NextRequest, NextResponse } from 'next/server';
import {
  requireSession, requireRole, isSessionUser, apiError, isUniqueViolation, paginate, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { PartnerSchema, PaginationSchema } from '@/lib/schemas';
import { toLikePattern } from '@/lib/utils/search';
import { getRecordValues } from '@/lib/utils/audit';
import sql from '@/lib/db';
import { z } from 'zod';

const QuerySchema = PaginationSchema.extend({
  q: z.string().optional(),
  type: z.enum(['supplier', 'customer', 'both']).optional(),
});

export async function GET(req: NextRequest) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const params = Object.fromEntries(req.nextUrl.searchParams);
  const query = QuerySchema.safeParse(params);
  if (!query.success) return apiError('Invalid query parameters', 400);

  const { page, limit, q, type } = query.data;
  const offset = (page - 1) * limit;

  const rows = await sql`
    SELECT *, COUNT(*) OVER() AS total_count
    FROM partners
    WHERE tenant_id = ${user.tenantId}
      AND is_active = true
      ${q ? sql`AND (code ILIKE ${toLikePattern(q)} OR name ILIKE ${toLikePattern(q)})` : sql``}
      ${type ? sql`AND (type = ${type} OR type = 'both')` : sql``}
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
  const parsed = PartnerSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());

  try {
    const partner = await sql.begin(async (tx) => {
      const [created] = await tx`
        INSERT INTO partners (
          tenant_id, code, name, type, postal_code,
          address, tel, email, contact_name
        ) VALUES (
          ${user.tenantId}, ${parsed.data.code}, ${parsed.data.name},
          ${parsed.data.type}, ${parsed.data.postalCode || null},
          ${parsed.data.address || null}, ${parsed.data.tel || null},
          ${parsed.data.email || null}, ${parsed.data.contactName || null}
        )
        RETURNING *
      `;
      await recordAudit(tx, req.headers, user, {
        action: 'create', targetType: 'partner', targetId: created.id, targetLabel: created.code,
        after: getRecordValues(created),
      });
      return created;
    });
    return NextResponse.json(partner, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError(`取引先コード「${parsed.data.code}」はすでに使われています`, 409);
    }
    return toErrorResponse(err, '[POST /api/partners]');
  }
}
