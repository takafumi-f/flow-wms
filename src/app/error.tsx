'use client';

import { LoadErrorMessage } from '@/components/layout/load-error-message';

export default function RootError({ retry }: { retry: () => void }) {
  return <main className="p-6"><LoadErrorMessage retry={retry} /></main>;
}
