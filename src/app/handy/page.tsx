import Link from 'next/link';
import { HandyHeader } from '@/components/handy/handy-header';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'ハンディ端末' };

const menus = [
  { href: '/handy/receive', label: '入荷検品', icon: '📦', desc: '届いた商品を検品して棚に格納' },
  { href: '/handy/pick', label: 'ピッキング', icon: '🔍', desc: '出荷する商品を棚から集める' },
  { href: '/handy/stocktake', label: '棚卸', icon: '🧮', desc: '棚の在庫を数えて記録' },
];

export default function HandyMenuPage() {
  return (
    <>
      <HandyHeader title="ハンディ端末メニュー" backHref="/" backLabel="PC画面" />
      <div className="grid gap-4">
        {menus.map((m) => (
          <Link
            key={m.href}
            href={m.href}
            className="flex items-center gap-4 rounded-xl border-2 border-gray-200 bg-white p-6 active:bg-blue-50"
          >
            <span className="text-4xl">{m.icon}</span>
            <span>
              <span className="block text-lg font-semibold text-gray-900">{m.label}</span>
              <span className="block text-base text-gray-500">{m.desc}</span>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
