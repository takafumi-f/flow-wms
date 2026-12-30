import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  apiError, BusinessError, isUniqueViolation, toErrorResponse,
} from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { SignupSchema } from '@/lib/schemas';
import { getPlanLimits } from '@/lib/utils/tenant';
import { isSignupEnabled } from '@/lib/utils/signup';
import sql from '@/lib/db';

const DUPLICATE_MESSAGE = 'このメールアドレスはすでに使われています';

// 使い始める会社の、会社・倉庫・最初の管理者をまとめて登録する
export async function POST(req: NextRequest) {
  if (!isSignupEnabled()) return apiError('アカウント作成は受け付けていません', 404);

  const body = await req.json().catch(() => null);
  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const d = parsed.data;
  const limits = getPlanLimits('free');

  try {
    const passwordHash = await bcrypt.hash(d.password, 10);
    await sql.begin(async (tx) => {
      // 大文字・小文字だけが違うメールアドレスも重複とみなす
      const [duplicate] = await tx`SELECT 1 FROM users WHERE lower(email) = lower(${d.email})`;
      if (duplicate) throw new BusinessError(DUPLICATE_MESSAGE, 409);

      const [tenant] = await tx`
        INSERT INTO tenants (name, plan, max_orders_per_month, max_users, max_warehouses)
        VALUES (
          ${d.companyName}, 'free',
          ${limits.maxOrdersPerMonth}, ${limits.maxUsers}, ${limits.maxWarehouses}
        )
        RETURNING id
      `;
      const [warehouse] = await tx`
        INSERT INTO warehouses (tenant_id, code, name)
        VALUES (${tenant.id}, 'WH001', ${d.warehouseName})
        RETURNING id
      `;
      const [admin] = await tx`
        INSERT INTO users (tenant_id, warehouse_id, email, password_hash, name, role)
        VALUES (${tenant.id}, ${warehouse.id}, ${d.email}, ${passwordHash}, ${d.name}, 'admin')
        RETURNING id
      `;
      await recordAudit(
        tx,
        req.headers,
        { id: admin.id, tenantId: tenant.id, warehouseId: warehouse.id, name: d.name },
        { action: 'signup', after: { company: d.companyName, warehouse: d.warehouseName } },
      );
    });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) return apiError(DUPLICATE_MESSAGE, 409);
    return toErrorResponse(err, '[POST /api/signup]');
  }
}
