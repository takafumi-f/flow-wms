'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { NavMenu, type NavMenuProps } from '@/components/layout/nav-menu';

// 画面の幅が狭いときのメニュー。ボタンを押すと、左から重ねて表示する
export function MobileMenu(props: NavMenuProps) {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();

  // ブラウザーの「戻る」で画面が変わったときも閉じる
  useEffect(() => dialogRef.current?.close(), [pathname]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="メニューを開く"
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
        className="flex h-11 w-11 items-center justify-center rounded-md text-xl text-gray-700 hover:bg-gray-100"
      >
        <span aria-hidden>☰</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-label="メニュー"
        // 中身は下の div が覆うため、dialog 自身が押されるのは、メニューの外側を押したときだけ
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-gray-900 backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-gray-700 pl-6 pr-3">
            <span className="text-lg font-bold text-white">FLOW WMS</span>
            <button
              type="button"
              aria-label="メニューを閉じる"
              onClick={close}
              className="flex h-11 w-11 items-center justify-center rounded-md text-xl text-gray-300 hover:bg-gray-800"
            >
              <span aria-hidden>✕</span>
            </button>
          </div>
          <NavMenu {...props} onNavigate={close} />
          <div className="shrink-0 border-t border-gray-700 p-3">
            <Link
              href="/account/password"
              onClick={close}
              className="block rounded-md px-3 py-3 text-sm font-medium text-gray-300 hover:bg-gray-800 hover:text-white"
            >
              パスワード変更
            </Link>
          </div>
        </div>
      </dialog>
    </div>
  );
}
