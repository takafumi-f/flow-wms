import Link from 'next/link';
import { connection } from 'next/server';
import { AuthShell } from '@/components/account/auth-shell';
import { LoginForm } from '@/components/account/login-form';
import { isSignupEnabled } from '@/lib/utils/signup';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ログイン' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ passwordChanged?: string }>;
}) {
  await connection(); // 環境変数を、ビルド時ではなく表示するときに読む
  const { passwordChanged } = await searchParams;

  return (
    <AuthShell title="ログイン">
      {passwordChanged && (
        <p role="status" className="mb-4 text-sm text-green-700 bg-green-50 rounded-md px-3 py-2">
          パスワードを変更しました。新しいパスワードでログインしてください
        </p>
      )}
      <LoginForm />
      {isSignupEnabled() && (
        <p className="mt-6 text-center text-sm">
          <Link href="/signup" className="text-blue-600 hover:underline">アカウントを作成する</Link>
        </p>
      )}
      {process.env.NODE_ENV !== 'production' && (
        <p className="mt-6 text-xs text-center text-gray-400">
          デモ: admin@demo.flowwms.jp / admin1234
        </p>
      )}
    </AuthShell>
  );
}
