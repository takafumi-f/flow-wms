'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { UserRole } from '@/types';

interface NavItem {
  href: string;
  label: string;
  icon: string;
  roles?: UserRole[];
  isPlatformOnly?: boolean; // 運営会社の管理者だけに表示する
}

const navItems: NavItem[] = [
  { href: '/', label: 'ダッシュボード', icon: '📊' },
  { href: '/receiving', label: '入荷管理', icon: '📦' },
  { href: '/shipping', label: '出荷管理', icon: '🚚' },
  { href: '/inventory', label: '在庫管理', icon: '🗄️' },
  { href: '/inventory/lots', label: 'ロット管理', icon: '🏷️' },
  { href: '/inventory/stocktake', label: '棚卸', icon: '🧮' },
  { href: '/alerts', label: 'アラート', icon: '🔔' },
  { href: '/handy', label: 'ハンディ端末', icon: '📱', roles: ['admin', 'manager', 'operator'] },
  { href: '/portal', label: 'クライアントポータル', icon: '🌐' },
  { href: '/billing', label: '請求明細', icon: '💴', roles: ['admin', 'manager'] },
  { href: '/reports', label: 'レポート', icon: '📈', roles: ['admin', 'manager'] },
  { href: '/location', label: 'ロケーション管理', icon: '🗂️', roles: ['admin', 'manager'] },
  { href: '/master/items', label: '商品マスタ', icon: '📋', roles: ['admin', 'manager'] },
  { href: '/master/partners', label: '取引先マスタ', icon: '🏢', roles: ['admin', 'manager'] },
  { href: '/master/users', label: 'ユーザー管理', icon: '👤', roles: ['admin'] },
  { href: '/master/warehouses', label: '倉庫管理', icon: '🏬', roles: ['admin'] },
  { href: '/audit-logs', label: '操作履歴', icon: '📝', roles: ['admin'] },
  { href: '/admin/clients', label: 'クライアント管理', icon: '🏭', isPlatformOnly: true },
];

interface SidebarProps {
  role: UserRole;
  isPlatformAdmin: boolean;
  tenantName?: string;
}

export function Sidebar({ role, isPlatformAdmin, tenantName }: SidebarProps) {
  const pathname = usePathname();

  const visibleItems = navItems.filter(
    (item) => (item.isPlatformOnly ? isPlatformAdmin : !item.roles || item.roles.includes(role)),
  );

  // 「在庫管理」と「棚卸」のように階層が重なる場合は、最も詳しく一致した項目だけを選択中にする
  const activeItem = visibleItems
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

  return (
    <aside className="flex h-full w-60 flex-col border-r border-gray-200 bg-gray-900">
      {/* ロゴ */}
      <div className="flex h-16 items-center gap-2 border-b border-gray-700 px-6">
        <span className="text-lg font-bold text-white">FLOW WMS</span>
      </div>

      {/* テナント名 */}
      {tenantName && (
        <div className="px-6 py-3 text-xs text-gray-400 truncate">{tenantName}</div>
      )}

      {/* ナビゲーション */}
      <nav className="flex-1 overflow-y-auto py-4">
        <ul className="space-y-1 px-3">
          {visibleItems.map((item) => {
            const isActive = item === activeItem;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`
                    flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium
                    transition-colors
                    ${isActive
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                    }
                  `}
                >
                  <span>{item.icon}</span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
