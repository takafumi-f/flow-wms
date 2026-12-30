import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import type { JWT } from '@auth/core/jwt';
import type { SessionUser, UserRole } from '@/types';

// NextAuth v5 セッション型拡張
declare module 'next-auth' {
  interface User {
    id: string;
    tenantId: string;
    warehouseId: string | null;
    role: UserRole;
    isPlatformOwner: boolean;
  }
  interface Session {
    user: {
      id: string;
      tenantId: string;
      warehouseId: string | null;
      name: string;
      email: string;
      role: UserRole;
      isPlatformOwner: boolean;
    };
  }
}

// next-auth/jwt は @auth/core/jwt の再エクスポートのため、定義元のモジュールを拡張する
declare module '@auth/core/jwt' {
  interface JWT {
    id: string;
    tenantId: string;
    warehouseId: string | null;
    role: UserRole;
    isPlatformOwner: boolean;
    sessionVersion: number;
  }
}

const IDLE_TIMEOUT_SECONDS = 60 * 60; // 無操作で再ログインを求めるまでの時間

interface UserRow {
  id: string;
  tenant_id: string;
  warehouse_id: string | null;
  name: string;
  email: string;
  role: UserRole;
  is_platform_owner: boolean;
}

const toSessionUser = (row: UserRow): SessionUser => ({
  id: row.id,
  tenantId: row.tenant_id,
  warehouseId: row.warehouse_id,
  name: row.name,
  email: row.email,
  role: row.role,
  isPlatformOwner: row.is_platform_owner,
});

async function findActiveUser(id: string) {
  const { default: sql } = await import('@/lib/db');
  const [row] = await sql<(UserRow & { session_version: number })[]>`
    SELECT u.id, u.tenant_id, u.warehouse_id, u.name, u.email, u.role, t.is_platform_owner,
           u.session_version
    FROM users u
    JOIN tenants t ON t.id = u.tenant_id
    WHERE u.id = ${id} AND u.is_active AND t.is_active
  `;
  return row ? { ...toSessionUser(row), sessionVersion: row.session_version } : null;
}

// リクエストごとに、ログイン中のユーザーと契約会社が有効か、現在の権限は何かをDBで確認する。
// null を返すと Cookie が削除され、未ログインになる
async function refreshToken(token: JWT): Promise<JWT | null> {
  try {
    const user = await findActiveUser(token.id);
    // ログインした後にパスワードが変わっていれば、ログインし直してもらう
    if (!user || user.sessionVersion !== token.sessionVersion) return null;
    return { ...token, ...user };
  } catch (err) {
    // DBの一時的な停止で全員がログアウトしないように、Cookie は残す。
    // どの画面とAPIもDBを使うため、停止中に操作できるようにはならない
    console.error('[auth] ユーザーの状態を確認できませんでした', err);
    return token;
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;

        // DBは動的インポートでクライアントサイドでのエラーを回避
        const { default: sql } = await import('@/lib/db');
        const { startLoginAttempt } = await import('@/lib/login-attempts');
        const { recordAudit } = await import('@/lib/audit');

        const [user] = await sql<(UserRow & { password_hash: string; can_login: boolean })[]>`
          SELECT u.id, u.tenant_id, u.warehouse_id, u.email,
                 u.password_hash, u.name, u.role, t.is_platform_owner,
                 u.is_active AND t.is_active AS can_login
          FROM users u
          JOIN tenants t ON t.id = u.tenant_id
          WHERE u.email = ${credentials.email as string}
        `;

        if (!user) return null;
        if (!(await startLoginAttempt(user.id))) return null;

        const isValid = await bcrypt.compare(credentials.password as string, user.password_hash);
        const sessionUser = toSessionUser(user);
        if (!isValid || !user.can_login) {
          await recordAudit(sql, request.headers, sessionUser, {
            action: 'login_failed', after: { reason: isValid ? 'inactive' : 'wrong_password' },
          });
          return null;
        }

        await sql.begin(async (tx) => {
          await tx`
            UPDATE users SET last_login_at = NOW(), failed_login_count = 0, locked_until = NULL
            WHERE id = ${user.id}
          `;
          await recordAudit(tx, request.headers, sessionUser, { action: 'login' });
        });
        return sessionUser;
      },
    }),
  ],
  session: { strategy: 'jwt', maxAge: IDLE_TIMEOUT_SECONDS },
  callbacks: {
    async jwt({ token, user }) {
      if (!user) return refreshToken(token);
      const loggedIn = await findActiveUser(user.id!);
      return loggedIn && { ...token, ...loggedIn };
    },
    async session({ session, token }) {
      session.user.id = token.id;
      session.user.tenantId = token.tenantId;
      session.user.warehouseId = token.warehouseId;
      session.user.role = token.role;
      session.user.isPlatformOwner = token.isPlatformOwner;
      return session;
    },
  },
  events: {
    async signOut(message) {
      if (!('token' in message) || !message.token) return;
      const { headers } = await import('next/headers');
      const { default: sql } = await import('@/lib/db');
      const { recordAudit } = await import('@/lib/audit');
      const { id, tenantId, warehouseId, name } = message.token;
      await recordAudit(
        sql, await headers(), { id, tenantId, warehouseId, name: name ?? '' }, { action: 'logout' },
      );
    },
  },
  pages: {
    signIn: '/login',
  },
});
