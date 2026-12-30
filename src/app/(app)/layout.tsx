import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/utils/role';
import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const user = session.user;

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar role={user.role} isPlatformAdmin={isPlatformAdmin(user)} tenantName={user.name} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header userName={user.name} role={user.role} />
        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
