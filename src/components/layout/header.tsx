'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { MobileMenu } from '@/components/layout/mobile-menu';
import type { NavMenuProps } from '@/components/layout/nav-menu';
import { Button } from '@/components/ui/button';
import { ROLE_LABELS } from '@/lib/utils/role';

interface HeaderProps {
  userName: string;
  menu: NavMenuProps;
}

export function Header({ userName, menu }: HeaderProps) {
  return (
    <header className="flex h-16 items-center justify-between border-b border-gray-200 bg-white px-3 lg:justify-end lg:px-6">
      <MobileMenu {...menu} />
      <div className="flex min-w-0 items-center gap-2 lg:gap-4">
        <div className="min-w-0 text-right">
          <p className="truncate text-sm font-medium text-gray-900">{userName}</p>
          <p className="text-xs text-gray-500">{ROLE_LABELS[menu.role] ?? menu.role}</p>
        </div>
        <Link href="/account/password" className="hidden text-sm text-gray-700 hover:underline lg:inline">
          パスワード変更
        </Link>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 shrink-0 lg:h-auto"
          onClick={() => signOut({ callbackUrl: '/login' })}
        >
          ログアウト
        </Button>
      </div>
    </header>
  );
}
