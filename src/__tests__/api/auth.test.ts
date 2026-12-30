import bcrypt from 'bcryptjs';
import NextAuth from 'next-auth';
import type { SessionUser } from '@/types';
import '../../lib/auth'; // `@/lib/auth` は偽物に置き換わるため、本物を相対パスで読み込む
import { addUser, createTenant, find, type Tenant } from './helpers/data';

// NextAuth に渡している設定を取り出し、このアプリで書いた処理だけを確認する
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(() => ({})) }));
jest.mock('next-auth/providers/credentials', () => ({
  __esModule: true, default: (options: unknown) => options,
}));

interface AuthConfig {
  providers: [{ authorize(credentials: Record<string, string>): Promise<SessionUser | null> }];
  callbacks: {
    jwt(args: { token: object; user?: SessionUser }): Promise<object>;
    session(args: { session: { user: object }; token: object }): Promise<{ user: object }>;
  };
}

const [[config]] = (NextAuth as unknown as jest.Mock<object, [AuthConfig]>).mock.calls;
const { authorize } = config.providers[0];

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
  const later = await config.callbacks.jwt({ token: loggedIn });
  const session = await config.callbacks.session({ session: { user: { name, email } }, token: later });
  expect(session.user).toEqual({ name, email, ...rest });
});
