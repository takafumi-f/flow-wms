'use client';

import { useState, type FormEvent } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function SignupForm() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    const { passwordConfirm, ...values } = Object.fromEntries(new FormData(e.currentTarget));
    if (values.password !== passwordConfirm) {
      setFieldErrors({ passwordConfirm: ['パスワードが一致しません'] });
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? '登録に失敗しました');
        setFieldErrors(data?.details?.fieldErrors ?? {});
        return;
      }
      await signIn('credentials', {
        email: values.email, password: values.password, redirect: false,
      });
      router.push('/');
      router.refresh();
    } catch {
      setError('通信に失敗しました。もう一度お試しください');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        label="会社名" name="companyName" autoComplete="organization" required maxLength={255}
        error={fieldErrors.companyName?.[0]}
      />
      <Input
        label="倉庫名" name="warehouseName" required maxLength={255} placeholder="例: 東京倉庫"
        error={fieldErrors.warehouseName?.[0]}
      />
      <Input
        label="お名前" name="name" autoComplete="name" required maxLength={255}
        error={fieldErrors.name?.[0]}
      />
      <Input
        label="メールアドレス" name="email" type="email" autoComplete="email" required maxLength={255}
        error={fieldErrors.email?.[0]}
      />
      <Input
        label="パスワード" name="password" type="password" autoComplete="new-password" required
        maxLength={72} error={fieldErrors.password?.[0]}
      />
      <p className="text-xs text-gray-500">8文字以上で、英字・数字・記号を含めてください</p>
      <Input
        label="パスワード（確認）" name="passwordConfirm" type="password" autoComplete="new-password"
        required maxLength={72} error={fieldErrors.passwordConfirm?.[0]}
      />

      {error && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{error}</p>
      )}

      <Button type="submit" className="w-full" isLoading={isLoading}>登録する</Button>
    </form>
  );
}
