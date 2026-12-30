import type { SessionUser } from '@/types';

// `@/lib/auth` の代わりに使う、ログイン状態の偽物（jest.config.ts で置き換えている）
let currentUser: SessionUser | null = null;

export function loginAs(user: SessionUser | null): void {
  currentUser = user;
}

export async function auth(): Promise<{ user: SessionUser } | null> {
  return currentUser && { user: currentUser };
}
