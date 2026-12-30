import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';

// ハンディ端末用。サイドバーを置かず、画面全体を作業に使う
export default async function HandyLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!hasRole(session.user.role, 'operator')) redirect('/');

  // PC画面と共用する部品の小さい文字も、端末で読める16pxにそろえる
  return (
    <main className="mx-auto min-h-screen w-full max-w-lg bg-gray-50 p-4 [&_.text-sm]:text-base! [&_.text-xs]:text-base!">
      {children}
    </main>
  );
}
