import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { AuthShell } from '@/components/account/auth-shell';
import { SignupForm } from '@/components/account/signup-form';
import { isSignupEnabled } from '@/lib/utils/signup';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'アカウント作成' };

export default async function SignupPage() {
  await connection(); // 環境変数を、ビルド時ではなく表示するときに読む
  if (!isSignupEnabled()) notFound();

  return (
    <AuthShell title="アカウント作成">
      <SignupForm />
      <p className="mt-6 text-center text-sm">
        <Link href="/login" className="text-blue-600 hover:underline">ログイン画面へ戻る</Link>
      </p>
    </AuthShell>
  );
}
