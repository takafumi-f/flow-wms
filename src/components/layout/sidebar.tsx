import { NavMenu, type NavMenuProps } from '@/components/layout/nav-menu';

// 画面の幅が狭いときは表示せず、ヘッダーのメニュー（MobileMenu）を使う
export function Sidebar(props: NavMenuProps) {
  return (
    <aside className="hidden h-full w-60 shrink-0 flex-col border-r border-gray-200 bg-gray-900 lg:flex">
      <div className="flex h-16 items-center gap-2 border-b border-gray-700 px-6">
        <span className="text-lg font-bold text-white">FLOW WMS</span>
      </div>
      <NavMenu {...props} />
    </aside>
  );
}
