import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/utils/role';
import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const user = session.user;
  const menu = { role: user.role, isPlatformAdmin: isPlatformAdmin(user), tenantName: user.name };

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar {...menu} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header userName={user.name} menu={menu} />
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
