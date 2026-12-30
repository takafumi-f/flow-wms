import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';
import { ReceivingCreateForm } from '@/components/receiving/create-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '入荷予定登録' };

export default async function NewReceivingPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!hasRole(session.user.role, 'operator')) redirect('/receiving');

  return <ReceivingCreateForm />;
}
