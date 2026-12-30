import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

const REPORTS = [
  { href: '/reports/daily', label: '入出荷日報' },
  { href: '/reports/inventory', label: '在庫レポート' },
  { href: '/reports/operations', label: '作業実績レポート' },
] as const;

// 空欄のまま送信した条件は、指定なしとして扱う
export async function getReportParams(
  searchParams: Promise<Record<string, string | string[] | undefined>>,
): Promise<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(await searchParams).filter(([, value]) => value !== ''));
}

interface ReportFrameProps {
  path: typeof REPORTS[number]['href'];
  conditions: ReactNode;
  downloads?: { label: string; query: Record<string, string> }[]; // 条件に誤りがあれば渡さない
  children: ReactNode;
}

export function ReportFrame({ path, conditions, downloads = [], children }: ReportFrameProps) {
  return (
    <div className="space-y-4">
      <nav aria-label="レポートの種類" className="flex gap-6 border-b border-gray-200">
        {REPORTS.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === path ? 'page' : undefined}
            className={`-mb-px border-b-2 pb-2 text-sm font-medium ${
              href === path
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <h1 className="text-xl font-semibold text-gray-900">
        {REPORTS.find(({ href }) => href === path)!.label}
      </h1>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {conditions}
          <Button type="submit" variant="secondary">表示</Button>
        </form>
        <div className="flex gap-3">
          {downloads.map(({ label, query }) => (
            <a
              key={label}
              href={`/api${path}?${new URLSearchParams(query)}`}
              {...(query.format === 'pdf' && { target: '_blank', rel: 'noopener' })}
              className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
            >
              {label}
            </a>
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}

export function ReportError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">{children}</p>
  );
}

export function toDateDownloads(date: string) {
  return [
    { label: 'PDF出力', query: { date, format: 'pdf' } },
    { label: 'CSV出力', query: { date, format: 'csv' } },
  ];
}
