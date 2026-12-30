import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { requireSession, isSessionUser, apiError, toErrorResponse } from '@/lib/api-helpers';
import { recordAudit } from '@/lib/audit';
import { LOCK_MINUTES, startLoginAttempt } from '@/lib/login-attempts';
import { PasswordChangeSchema } from '@/lib/schemas';
import sql from '@/lib/db';

export async function PUT(req: NextRequest) {
  const user = await requireSession();
  if (!isSessionUser(user)) return user;

  const body = await req.json().catch(() => null);
  const parsed = PasswordChangeSchema.safeParse(body);
  if (!parsed.success) return apiError('入力内容に誤りがあります', 400, parsed.error.flatten());
  const { currentPassword, newPassword } = parsed.data;

  try {
    // ログインしたままの端末から、現在のパスワードを何度も試されないようにする
    if (!(await startLoginAttempt(user.id))) {
      return apiError(`続けて間違えたため、${LOCK_MINUTES}分間変更できません`, 429);
    }
    const [current] = await sql`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!current || !(await bcrypt.compare(currentPassword, current.password_hash))) {
      return apiError('現在のパスワードが正しくありません', 422);
    }
    if (currentPassword === newPassword) {
      return apiError('現在とは違うパスワードを入力してください', 422);
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await sql.begin(async (tx) => {
      await tx`
        UPDATE users
        SET password_hash = ${passwordHash}, session_version = session_version + 1,
            failed_login_count = 0, locked_until = NULL
        WHERE id = ${user.id}
      `;
      await recordAudit(tx, req.headers, user, { action: 'password_change' });
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err, '[PUT /api/account/password]');
  }
}
