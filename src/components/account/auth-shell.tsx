import type { ReactNode } from 'react';

// ログイン前の画面の共通の枠
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-gray-900">FLOW WMS</h1>
          <p className="mt-1 text-sm text-gray-500">EC特化型SaaS倉庫管理システム</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <h2 className="mb-6 text-lg font-semibold text-gray-900">{title}</h2>
          {children}
        </div>
      </div>
    </div>
  );
}
