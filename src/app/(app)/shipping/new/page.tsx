import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/utils/role';
import { ShippingCreateForm } from '@/components/shipping/create-form';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: '出荷指示登録' };

export default async function NewShippingPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (!hasRole(session.user.role, 'operator')) redirect('/shipping');

  return <ShippingCreateForm />;
}
