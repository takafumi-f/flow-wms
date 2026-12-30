'use client';

import { useState, type FormEvent } from 'react';
import { signOut } from 'next-auth/react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';

export function PasswordForm() {
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    const { passwordConfirm, ...values } = Object.fromEntries(new FormData(e.currentTarget));
    if (values.newPassword !== passwordConfirm) {
      setFieldErrors({ passwordConfirm: ['新しいパスワードが一致しません'] });
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/account/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? '変更に失敗しました');
        setFieldErrors(data?.details?.fieldErrors ?? {});
        return;
      }
      await signOut({ callbackUrl: '/login?passwordChanged=1' });
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="max-w-md space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">パスワード変更</h1>
      <Card>
        <CardHeader><CardTitle>新しいパスワードの設定</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="現在のパスワード" name="currentPassword" type="password"
              autoComplete="current-password" required error={fieldErrors.currentPassword?.[0]}
            />
            <Input
              label="新しいパスワード" name="newPassword" type="password"
              autoComplete="new-password" required maxLength={72}
              error={fieldErrors.newPassword?.[0]}
            />
            <p className="text-xs text-gray-500">8文字以上で、英字・数字・記号を含めてください</p>
            <Input
              label="新しいパスワード（確認）" name="passwordConfirm" type="password"
              autoComplete="new-password" required maxLength={72}
              error={fieldErrors.passwordConfirm?.[0]}
            />
            {error && (
              <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
            )}
            <p className="text-sm text-gray-600">
              変更すると、ほかの端末も含めてログアウトします。新しいパスワードでログインし直してください。
            </p>
            <Button type="submit" isLoading={isLoading}>変更する</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
