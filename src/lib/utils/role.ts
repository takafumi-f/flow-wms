import type { UserRole } from '@/types';

const ROLE_LEVEL: Record<UserRole, number> = {
  viewer: 0,
  operator: 1,
  manager: 2,
  admin: 3,
};

// 指定したロール以上の権限を持つか
export function hasRole(role: UserRole, minRole: UserRole): boolean {
  return (ROLE_LEVEL[role] ?? -1) >= ROLE_LEVEL[minRole];
}

// 契約会社すべての情報を扱えるのは、FLOW WMS の運営会社の管理者だけ
export function isPlatformAdmin(user: { role: UserRole; isPlatformOwner: boolean }): boolean {
  return user.role === 'admin' && user.isPlatformOwner;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: '管理者',
  manager: 'マネージャー',
  operator: 'オペレーター',
  viewer: '閲覧者',
};
