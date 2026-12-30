import Link from 'next/link';

interface HandyHeaderProps {
  title: string;
  backHref: string;
  backLabel: string;
}

export function HandyHeader({ title, backHref, backLabel }: HandyHeaderProps) {
  return (
    <header className="mb-4 flex items-center gap-3 border-b border-gray-200 pb-2">
      <Link href={backHref} className="flex h-14 shrink-0 items-center text-base text-blue-600">
        ← {backLabel}
      </Link>
      <h1 className="min-w-0 break-all text-lg font-bold text-gray-900">{title}</h1>
    </header>
  );
}
