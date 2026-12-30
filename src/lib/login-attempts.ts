import sql from '@/lib/db';

export const MAX_LOGIN_FAILURES = 5;
export const LOCK_MINUTES = 30;

// パスワードを確かめる前に1回分を数える。ロック中なら false を返す。
// 確かめた後に数えると、同時に大量に試されたときに上限を超えて確かめられてしまう
export async function startLoginAttempt(userId: string): Promise<boolean> {
  // 前回のロックの期限が過ぎていれば、1回目から数え直す
  const rows = await sql`
    UPDATE users
    SET failed_login_count = CASE WHEN locked_until IS NULL THEN failed_login_count + 1 ELSE 1 END,
        locked_until = CASE
          WHEN locked_until IS NULL AND failed_login_count + 1 >= ${MAX_LOGIN_FAILURES}
          THEN NOW() + make_interval(mins => ${LOCK_MINUTES})
        END
    WHERE id = ${userId} AND (locked_until IS NULL OR locked_until <= NOW())
    RETURNING id
  `;
  return rows.length > 0;
}

// パスワードが正しかったとき、失敗の回数を0に戻す
export async function clearLoginFailures(userId: string): Promise<void> {
  await sql`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ${userId}`;
}
