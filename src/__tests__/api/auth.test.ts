import bcrypt from 'bcryptjs';
import NextAuth from 'next-auth';
import type { SessionUser } from '@/types';
import '../../lib/auth'; // `@/lib/auth` は偽物に置き換わるため、本物を相対パスで読み込む
import sql from '@/lib/db';
import {
  addUser, addWarehouse, createTenant, find, getAuditLogs, type Tenant,
} from './helpers/data';
import { muteErrorLog } from './helpers/request';

// NextAuth に渡している設定を取り出し、このアプリで書いた処理だけを確認する
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(() => ({})) }));
jest.mock('next-auth/providers/credentials', () => ({
  __esModule: true, default: (options: unknown) => options,
}));

interface AuthConfig {
  providers: [{
    authorize(credentials: Record<string, string>, request: Request): Promise<SessionUser | null>;
  }];
  callbacks: {
    jwt(args: { token: object; user?: SessionUser }): Promise<object | null>;
    session(args: { session: { user: object }; token: object }): Promise<{ user: object }>;
  };
  events: { signOut(message: { token: object | null }): Promise<void> };
}

const [[config]] = (NextAuth as unknown as jest.Mock<object, [AuthConfig]>).mock.calls;
const IP = '192.0.2.20'; // ほかのテストでは使わない値
const headers = new Headers({ 'x-forwarded-for': IP });
const authorize = (credentials: Record<string, string>) => (
  config.providers[0].authorize(credentials, new Request('http://localhost/', { headers }))
);
jest.mock('next/headers', () => ({ headers: async () => headers }));

const password = 'correct-1!';
let tenant: Tenant;
let user: SessionUser;

beforeEach(async () => {
  tenant = await createTenant();
  user = await addUser(tenant.id, tenant.warehouseId, {
    role: 'manager', password_hash: await bcrypt.hash(password, 4),
  });
});

it('[A-AUT-01] 正しいパスワードでログインでき、最終ログイン日時を記録する', async () => {
  // toEqual のため、パスワードなどの余分な項目があれば失敗する
  expect(await authorize({ email: user.email, password })).toEqual(user);
  expect((await find('users', user.id)).last_login_at).toBeInstanceOf(Date);
});

it('[A-AUT-02] パスワードの誤りと、登録のないメールアドレスは拒否する', async () => {
  expect(await authorize({ email: user.email, password: 'wrong-1!' })).toBeNull();
  expect(await authorize({ email: 'unknown@example.com', password })).toBeNull();
  expect((await find('users', user.id)).last_login_at).toBeNull();
});

it('[A-AUT-03] 無効にしたユーザーはログインできない', async () => {
  const inactive = await addUser(tenant.id, tenant.warehouseId, {
    is_active: false, password_hash: await bcrypt.hash(password, 4),
  });
  expect(await authorize({ email: inactive.email, password })).toBeNull();
});

it('[A-AUT-04] メールアドレスかパスワードが空なら拒否する', async () => {
  expect(await authorize({ email: '', password })).toBeNull();
  expect(await authorize({ email: user.email, password: '' })).toBeNull();
});

it('[A-AUT-05] 会社・倉庫・権限を、ログイン後の情報に引き継ぐ', async () => {
  const { name, email, ...rest } = user;
  const loggedIn = await config.callbacks.jwt({ token: {}, user });
  const later = await config.callbacks.jwt({ token: loggedIn! });
  const session = await config.callbacks.session({ session: { user: { name, email } }, token: later! });
  expect(session.user).toEqual({ name, email, ...rest });
});

it('[A-AUT-06] ログイン中に無効にしたユーザーは、次のアクセスで未ログインになる', async () => {
  const token = await config.callbacks.jwt({ token: {}, user });
  expect(await config.callbacks.jwt({ token: token! })).not.toBeNull();
  await sql`UPDATE users SET is_active = false WHERE id = ${user.id}`;
  expect(await config.callbacks.jwt({ token: token! })).toBeNull();
});

it('[A-AUT-07] ログイン中に変えた権限・担当倉庫・名前は、次のアクセスから反映される', async () => {
  const token = await config.callbacks.jwt({ token: {}, user });
  const warehouse = await addWarehouse(tenant.id);
  await sql`
    UPDATE users SET role = 'viewer', warehouse_id = ${warehouse.id}, name = '新しい名前'
    WHERE id = ${user.id}
  `;
  expect(await config.callbacks.jwt({ token: token! })).toMatchObject({
    id: user.id, role: 'viewer', warehouseId: warehouse.id, name: '新しい名前',
  });
});

it('[A-AUT-09] 契約を停止した会社のユーザーは使えず、再開すれば元どおり使える', async () => {
  const token = await config.callbacks.jwt({ token: {}, user });
  await sql`UPDATE tenants SET is_active = false WHERE id = ${tenant.id}`;
  expect(await authorize({ email: user.email, password })).toBeNull();
  expect(await config.callbacks.jwt({ token: token! })).toBeNull();

  await sql`UPDATE tenants SET is_active = true WHERE id = ${tenant.id}`;
  expect(await authorize({ email: user.email, password })).toEqual(user);
});

it('[A-AUT-15] パスワードを変えると、それまでのログインは無効になる', async () => {
  const token = await config.callbacks.jwt({ token: {}, user });
  await sql`UPDATE users SET session_version = session_version + 1 WHERE id = ${user.id}`;
  expect(await config.callbacks.jwt({ token: token! })).toBeNull();
  const again = await config.callbacks.jwt({ token: {}, user });
  expect(await config.callbacks.jwt({ token: again! })).not.toBeNull();
});

it('[A-AUT-16] 確認に必要な値のない古いログイン情報は、受け付けない', async () => {
  expect(await config.callbacks.jwt({ token: { id: user.id } })).toBeNull();
  await sql`UPDATE users SET is_active = false WHERE id = ${user.id}`;
  expect(await config.callbacks.jwt({ token: { id: user.id } })).toBeNull();
});

describe('ログイン失敗のロック', () => {
  const login = (value = password) => authorize({ email: user.email, password: value });
  const fail = async (times: number) => {
    for (let i = 0; i < times; i++) expect(await login('wrong-1!')).toBeNull();
  };

  it('[A-AUT-10] 5回続けて失敗すると、正しいパスワードでも30分間ログインできない', async () => {
    await fail(5);
    expect(await login()).toBeNull();
    const [{ minutes }] = await sql`
      SELECT EXTRACT(EPOCH FROM locked_until - NOW()) / 60 AS minutes FROM users WHERE id = ${user.id}
    `;
    expect(Number(minutes)).toBeGreaterThan(29);
    expect(Number(minutes)).toBeLessThanOrEqual(30);
  });

  it('[A-AUT-11] 4回の失敗ではロックせず、成功すると回数を0に戻す', async () => {
    await fail(4);
    expect(await login()).toEqual(user);
    await fail(4);
    expect(await login()).toEqual(user);
  });

  it('[A-AUT-12] ロックの期限が過ぎれば、また5回まで試せる', async () => {
    await fail(5);
    await sql`UPDATE users SET locked_until = NOW() - interval '1 second' WHERE id = ${user.id}`;
    await fail(4);
    expect(await login()).toEqual(user);
  });

  it('[A-AUT-13] 同時に何度試しても、パスワードを確かめるのは5回まで', async () => {
    const compare = jest.spyOn(bcrypt, 'compare');
    await Promise.all(Array.from({ length: 20 }, () => login('wrong-1!')));
    expect(compare).toHaveBeenCalledTimes(5);
  });

  it('[A-AUT-14] ほかのユーザーの失敗では、ロックされない', async () => {
    const other = await addUser(tenant.id, tenant.warehouseId, {
      password_hash: await bcrypt.hash(password, 4),
    });
    await fail(5);
    expect(await authorize({ email: other.email, password })).toEqual(other);
  });
});

describe('監査ログ', () => {
  const summaries = async () => (await getAuditLogs(tenant.id)).map((l) => [l.action, l.after]);

  it('[A-AUT-17] ログイン・失敗・ログアウトを、操作した人とIPアドレスとともに記録する', async () => {
    await authorize({ email: user.email, password: 'wrong-1!' });
    await authorize({ email: user.email, password });
    const token = await config.callbacks.jwt({ token: { name: user.name }, user });
    await config.events.signOut({ token });
    expect(await summaries()).toEqual([
      ['login_failed', { reason: 'wrong_password' }], ['login', null], ['logout', null],
    ]);
    for (const log of await getAuditLogs(tenant.id)) {
      expect(log).toMatchObject({ userId: user.id, userName: user.name, ip: IP });
    }
  });

  it('[A-AUT-18] 無効なユーザーのログインは、正しいパスワードでも失敗として記録する', async () => {
    await sql`UPDATE users SET is_active = false WHERE id = ${user.id}`;
    expect(await authorize({ email: user.email, password })).toBeNull();
    expect(await summaries()).toEqual([['login_failed', { reason: 'inactive' }]]);
  });

  it('[A-AUT-19] 登録のないメールアドレスと、ロック中の試行は記録しない', async () => {
    const count = async () => (await sql`SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE ip_address = ${IP}`)[0].cnt;
    const before = await count();
    await authorize({ email: 'unknown@example.com', password });
    expect(await count()).toBe(before);
    for (let i = 0; i < 8; i++) await authorize({ email: user.email, password: 'wrong-1!' });
    expect(await summaries()).toHaveLength(5);
  });
});

// DBの部品を偽物に置き換えたままになるため、最後に実行する
it('[A-AUT-08] DBに接続できない間も、ログイン状態を残す', async () => {
  muteErrorLog();
  const token = await config.callbacks.jwt({ token: {}, user });
  jest.resetModules();
  jest.doMock('@/lib/db', () => ({
    __esModule: true, default: () => Promise.reject(new Error('接続できません')),
  }));
  expect(await config.callbacks.jwt({ token: token! })).toEqual(token);
});
