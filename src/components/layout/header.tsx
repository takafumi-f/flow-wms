'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { ROLE_LABELS } from '@/lib/utils/role';
import type { UserRole } from '@/types';

interface HeaderProps {
  userName: string;
  role: UserRole;
}

export function Header({ userName, role }: HeaderProps) {
  return (
    <header className="flex h-16 items-center justify-between border-b border-gray-200 bg-white px-6">
      <div className="flex-1" />
      <div className="flex items-center gap-4">
        <div className="text-right">
          <p className="text-sm font-medium text-gray-900">{userName}</p>
          <p className="text-xs text-gray-500">{ROLE_LABELS[role] ?? role}</p>
        </div>
        <Link href="/account/password" className="text-sm text-gray-700 hover:underline">
          パスワード変更
        </Link>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => signOut({ callbackUrl: '/login' })}
        >
          ログアウト
        </Button>
      </div>
    </header>
  );
}
