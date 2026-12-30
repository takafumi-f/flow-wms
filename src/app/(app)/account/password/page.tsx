import { PasswordForm } from '@/components/account/password-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'パスワード変更' };

export default function PasswordPage() {
  return <PasswordForm />;
}
