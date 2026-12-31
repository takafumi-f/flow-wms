'use client';

import { LoadErrorMessage } from '@/components/layout/load-error-message';

// サイドバーは残る
export default function AppError({ retry }: { retry: () => void }) {
  return <LoadErrorMessage retry={retry} />;
}
